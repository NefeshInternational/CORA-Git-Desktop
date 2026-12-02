import * as dgram from 'dgram'
import { IDiscoveredCoraServer } from '../lib/cora-types'

const MDNS_ADDR = '224.0.0.251'
const MDNS_PORT = 5353
const SERVICE_TYPE = '_cora-git._tcp.local'

const TYPE_A = 1
const TYPE_PTR = 12
const TYPE_TXT = 16
const TYPE_SRV = 33

/** Encode a DNS domain name into length-prefixed labels terminated by 0x00. */
function encodeDnsName(name: string): Buffer {
  const labels = name.replace(/\.$/, '').split('.')
  const parts: Buffer[] = []
  for (const label of labels) {
    const buf = Buffer.from(label, 'utf8')
    parts.push(Buffer.from([buf.length]), buf)
  }
  parts.push(Buffer.from([0]))
  return Buffer.concat(parts)
}

/** Build a standard mDNS PTR query packet for `_cora-git._tcp.local`. */
function buildPtrQuery(serviceName: string): Buffer {
  const header = Buffer.alloc(12)
  header.writeUInt16BE(0, 0) // ID = 0 (mDNS)
  header.writeUInt16BE(0, 2) // Flags = standard query
  header.writeUInt16BE(1, 4) // QDCOUNT = 1
  const qname = encodeDnsName(serviceName)
  const qfooter = Buffer.alloc(4)
  qfooter.writeUInt16BE(TYPE_PTR, 0)
  qfooter.writeUInt16BE(1, 2) // Class IN
  return Buffer.concat([header, qname, qfooter])
}

/** Read a DNS name with RFC 1035 compression pointer support. */
function readDnsName(
  buf: Buffer,
  offset: number
): { name: string; nextOffset: number } {
  const labels: string[] = []
  let pos = offset
  let jumped = false
  let nextOffset = offset
  let safety = 0

  while (pos < buf.length && safety++ < 64) {
    const len = buf[pos]
    if (len === 0) {
      if (!jumped) {
        nextOffset = pos + 1
      }
      break
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) {
        break
      }
      const ptr = ((len & 0x3f) << 8) | buf[pos + 1]
      if (!jumped) {
        nextOffset = pos + 2
        jumped = true
      }
      pos = ptr
    } else {
      const start = pos + 1
      const end = start + len
      if (end > buf.length) {
        break
      }
      labels.push(buf.slice(start, end).toString('utf8'))
      pos = end
    }
  }

  return { name: labels.join('.'), nextOffset }
}

interface IParsedMdnsRecords {
  readonly ptrs: string[]
  readonly srvs: Map<string, { target: string; port: number }>
  readonly txts: Map<string, Record<string, string>>
  readonly addrs: Map<string, string>
}

function parseMdnsResponse(buf: Buffer): IParsedMdnsRecords {
  const result: IParsedMdnsRecords = {
    ptrs: [],
    srvs: new Map(),
    txts: new Map(),
    addrs: new Map(),
  }

  if (buf.length < 12) {
    return result
  }

  const qdCount = buf.readUInt16BE(4)
  const anCount = buf.readUInt16BE(6)
  const nsCount = buf.readUInt16BE(8)
  const arCount = buf.readUInt16BE(10)
  const totalRecords = anCount + nsCount + arCount

  let offset = 12
  for (let i = 0; i < qdCount && offset < buf.length; i++) {
    offset = readDnsName(buf, offset).nextOffset + 4
  }

  for (let i = 0; i < totalRecords && offset + 10 <= buf.length; i++) {
    const { name, nextOffset } = readDnsName(buf, offset)
    offset = nextOffset
    if (offset + 10 > buf.length) {
      break
    }
    const rtype = buf.readUInt16BE(offset)
    const rdlength = buf.readUInt16BE(offset + 8)
    const rdataStart = offset + 10
    const rdataEnd = rdataStart + rdlength
    if (rdataEnd > buf.length) {
      break
    }

    const lowerName = name.toLowerCase()

    if (rtype === TYPE_PTR && lowerName === SERVICE_TYPE) {
      const target = readDnsName(buf, rdataStart).name
      if (target) {
        result.ptrs.push(target)
      }
    } else if (rtype === TYPE_SRV && rdlength >= 6) {
      const port = buf.readUInt16BE(rdataStart + 4)
      const target = readDnsName(buf, rdataStart + 6).name
      result.srvs.set(lowerName, { target, port })
    } else if (rtype === TYPE_TXT) {
      const txt: Record<string, string> = {}
      let p = rdataStart
      while (p < rdataEnd) {
        const l = buf[p++]
        if (l === 0 || p + l > rdataEnd) {
          break
        }
        const entry = buf.slice(p, p + l).toString('utf8')
        p += l
        const eq = entry.indexOf('=')
        if (eq > 0) {
          txt[entry.slice(0, eq)] = entry.slice(eq + 1)
        }
      }
      result.txts.set(lowerName, txt)
    } else if (rtype === TYPE_A && rdlength === 4) {
      const ip = `${buf[rdataStart]}.${buf[rdataStart + 1]}.${buf[rdataStart + 2]}.${buf[rdataStart + 3]}`
      result.addrs.set(lowerName, ip)
    }

    offset = rdataEnd
  }

  return result
}

/**
 * Browse the local network for `_cora-git._tcp.local.` CORA Servers via mDNS.
 * Resolves with all unique servers discovered within `timeoutMs`.
 */
export async function discoverCoraServersViaMdns(
  timeoutMs: number = 2500
): Promise<ReadonlyArray<IDiscoveredCoraServer>> {
  return new Promise(resolve => {
    const discovered = new Map<string, IDiscoveredCoraServer>()
    const srvs = new Map<string, { target: string; port: number }>()
    const txts = new Map<string, Record<string, string>>()
    const addrs = new Map<string, string>()
    const instances = new Set<string>()

    let socket: dgram.Socket | null = null
    let finished = false

    const finalize = () => {
      if (finished) {
        return
      }
      finished = true
      if (socket) {
        try {
          socket.close()
        } catch {
          // ignore close errors
        }
        socket = null
      }

      for (const instance of instances) {
        const key = instance.toLowerCase()
        const srv = srvs.get(key)
        const txt = txts.get(key) ?? {}
        const host =
          (srv && addrs.get(srv.target.toLowerCase())) ||
          srv?.target ||
          ''
        const port = srv?.port ?? 443
        const giteaUrl = txt.gitea_url || (host ? `http://${host}:${port}` : null)
        const displayName =
          txt.name || instance.replace(/\._cora-git\._tcp\.local\.?$/i, '')

        if (giteaUrl) {
          discovered.set(giteaUrl, {
            name: displayName,
            host,
            port,
            giteaUrl,
            discoveryPath: txt.discovery_path || '/.well-known/cora',
            version: txt.version,
            oauthClientId: txt.oauth_client_id,
          })
        }
      }

      resolve(Array.from(discovered.values()))
    }

    const timer = setTimeout(finalize, timeoutMs)

    try {
      socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })

      socket.on('error', () => {
        clearTimeout(timer)
        finalize()
      })

      socket.on('message', (msg, rinfo) => {
        try {
          const parsed = parseMdnsResponse(msg)
          for (const ptr of parsed.ptrs) {
            instances.add(ptr)
          }
          for (const [k, v] of parsed.srvs) {
            srvs.set(k, v)
            if (k.endsWith(`.${SERVICE_TYPE}`)) {
              instances.add(k)
            }
          }
          for (const [k, v] of parsed.txts) {
            txts.set(k, v)
          }
          for (const [k, v] of parsed.addrs) {
            addrs.set(k, v)
          }
          // Fallback: if SRV target wasn't accompanied by an A record, remember sender IP
          for (const [, srv] of parsed.srvs) {
            const targetKey = srv.target.toLowerCase()
            if (!addrs.has(targetKey) && rinfo.address) {
              addrs.set(targetKey, rinfo.address)
            }
          }
        } catch {
          // ignore malformed mDNS packets from unrelated devices
        }
      })

      socket.bind(0, () => {
        if (!socket) {
          return
        }
        try {
          const query = buildPtrQuery(SERVICE_TYPE)
          socket.send(query, 0, query.length, MDNS_PORT, MDNS_ADDR)
        } catch {
          clearTimeout(timer)
          finalize()
        }
      })
    } catch {
      clearTimeout(timer)
      finalize()
    }
  })
}
