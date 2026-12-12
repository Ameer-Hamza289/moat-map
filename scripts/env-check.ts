// npm run env:check  (add -- --production to check as a production deploy would)
// Prints missing or risky environment variables by name and exits 1 when a required one is missing.
import { checkEnv, reportEnv } from '../lib/env';

const production = process.argv.includes('--production') || process.env.NODE_ENV === 'production';
process.exit(reportEnv(checkEnv(process.env, production)) ? 0 : 1);
