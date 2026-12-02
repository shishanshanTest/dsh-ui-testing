// The B3 fixture runner has no outbound path except its own authenticated loopback endpoint.
export function fixtureSandbox(port, sitePort) {
  const valid = n => Number.isInteger(n) && n >= 1024 && n <= 65535;
  if (!valid(port) || (sitePort !== undefined && (!valid(sitePort) || port === sitePort))) throw new TypeError('Invalid fixture runner control port');
  return `(version 1) (allow default) (deny network*)
(allow network-bind network-inbound (local ip "localhost:${port}"))
(allow network-outbound (remote ip "localhost:${port}"))${sitePort===undefined?'':`\n(allow network-outbound (remote ip "localhost:${sitePort}"))`}`;
}
