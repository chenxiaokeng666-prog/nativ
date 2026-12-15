const MAX_PAYLOAD_CHARS = 1_000_000;

/**
 * A hook's JSON payload on stdin, or undefined when there is none within a second, it is not JSON or it is
 * over the cap. The hooks that run every step read it here, away from the heavy check module.
 */
export function readHookStdin(stream: NodeJS.ReadStream = process.stdin): Promise<unknown> {
  if (stream.isTTY) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let data = '';
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      try {
        resolve(data.trim() ? JSON.parse(data) : undefined);
      } catch {
        resolve(undefined);
      }
    };
    setTimeout(done, 1000).unref();
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => {
      data += chunk;
      if (data.length > MAX_PAYLOAD_CHARS) done();
    });
    stream.on('end', done);
    stream.on('error', done);
  });
}
