import { Socket } from 'node:net';

/**
 * Raw network printer transport (CMSR-61): writes ESC/POS bytes to a printer that listens on TCP
 * (usually port 9100). There is no application-level acknowledgement in raw printing, so the error
 * tells the caller whether any bytes left this process: after a partial write the job may have printed
 * and must be treated as printed (fiscal-safe), while a failed connection certainly did not print.
 */
export class PrinterTransportError extends Error {
  public constructor(
    message: string,
    public readonly bytesWritten: boolean,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'PrinterTransportError';
  }
}

export type NetworkPrinterTarget = { host: string; port: number; timeoutMs?: number };

/** Writes `bytes` then half-closes the socket. Resolves once the printer closed the connection. */
export function sendToPrinter(bytes: Uint8Array, target: NetworkPrinterTarget): Promise<void> {
  const timeoutMs = target.timeoutMs ?? 5000;
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    let written = false;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve();
    };
    const transportError = (message: string, cause?: unknown) =>
      new PrinterTransportError(`${target.host}:${target.port}: ${message}`, written, cause === undefined ? undefined : { cause });

    const timer = setTimeout(() => {
      finish(transportError(written ? 'the printer did not confirm the job in time' : 'the printer did not answer in time'));
    }, timeoutMs);

    socket.setNoDelay(true);
    socket.once('error', (error: Error) => finish(transportError(error.message, error)));
    socket.once('close', () => finish());
    socket.connect({ host: target.host, port: target.port }, () => {
      socket.write(bytes, (error?: Error | null) => {
        if (error) return finish(transportError(error.message, error));
        written = true;
        socket.end();
      });
    });
  });
}
