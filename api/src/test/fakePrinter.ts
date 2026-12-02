import { createServer, type AddressInfo, type Socket } from 'node:net';

/**
 * An in-process raw network printer for e2e tests (CMSR-61): records the ESC/POS bytes it receives.
 * `waitForJob()` resolves after a connection closed, so a test can assert what was printed.
 */
export async function startFakePrinter() {
  const chunks: Buffer[] = [];
  const sockets = new Set<Socket>();
  let jobs = 0;
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('close', () => {
      sockets.delete(socket);
      jobs += 1;
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  return {
    host: '127.0.0.1',
    port,
    bytes: () => Buffer.concat(chunks),
    jobs: () => jobs,
    reset: () => {
      chunks.length = 0;
      jobs = 0;
    },
    /** Waits until at least one job arrived (the API resolves after the printer closes the socket). */
    waitForJob: async (timeoutMs = 2000) => {
      const start = Date.now();
      while (jobs === 0 && Date.now() - start < timeoutMs) await sleep(20);
      if (jobs === 0) throw new Error('No print job arrived');
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

/** A TCP port nothing listens on (bind then release), for PRINTER_UNREACHABLE. */
export async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}
