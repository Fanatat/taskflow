import { createHash, randomBytes } from 'node:crypto'

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex')
export const newKey = () => 'tf_live_' + randomBytes(32).toString('hex')
export const keyMetadata = (key: string) => ({ keyPrefix: key.slice(0, 12), keySuffix: key.slice(-4) })
