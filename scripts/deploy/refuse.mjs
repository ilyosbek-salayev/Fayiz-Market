// `npm run deploy` in apps/api used to upload the local config under the production Worker's name. It never deploys.
import { refusal } from './gate.mjs';
console.error(refusal('`npm run deploy` is not a deploy path of this project')); process.exit(1);
