// Starts the local mock Operator API on 127.0.0.1:4180. (4100 is the real gateway's Operator API port: the mock never takes it.)
import { createMock } from './app';

const port = Number(process.env.MOCK_PORT || 4180);
createMock({ port }).listen().then(() => console.log(`[mock] Operator API on http://127.0.0.1:${port}  (sign in: ops@compact.test / compact-ops-1 + TOTP; legacy ops@fllare.test / fllare-ops-1 also works, secret in mock/totp.ts)`));
