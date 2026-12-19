/* eslint-disable @typescript-eslint/no-require-imports */
// Solo este árbol de procesos. Limita los sockets TCP de Node a loopback.
const net = require('node:net')
const original = net.Socket.prototype.connect
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : net._normalizeArgs(args)[0]
  if (
    options?.port &&
    options.host &&
    !['::1', '127.0.0.1', 'localhost', '::ffff:127.0.0.1'].includes(options.host)
  )
    throw Error('Conexión externa bloqueada en ensayo sin red')
  return original.apply(this, args)
}
