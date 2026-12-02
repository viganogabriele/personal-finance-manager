// Generate synthetic 1Money data for local checks.
import { demoCsv } from '../src/features/demo/data.mjs';
process.stdout.write(demoCsv());
