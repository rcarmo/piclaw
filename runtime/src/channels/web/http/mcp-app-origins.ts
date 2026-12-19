export function parseMcpAppOrigins(host: string, sandbox: string) {
  const urls = [host, sandbox].map((value) => {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.origin !== value)
      throw Error("Expected an exact HTTP(S) origin");
    return url;
  });
  const [main, proxy] = urls as [URL, URL];
  if (main.origin === proxy.origin)
    throw Error("The MCP Apps sandbox must use a separate origin");
  const loopback = (url: URL) =>
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    !(loopback(main) && loopback(proxy)) &&
    (main.protocol !== "https:" ||
      proxy.protocol !== "https:" ||
      main.hostname === proxy.hostname)
  ) {
    throw Error("MCP Apps requires a dedicated HTTPS sandbox hostname");
  }
  return { hostOrigin: main.origin, sandboxOrigin: proxy.origin };
}
