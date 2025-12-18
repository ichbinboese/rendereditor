import { claimNextRenderJob } from './db';
import { processRenderJob } from './render-simulator';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const loop = async () => {
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const jobId = await claimNextRenderJob();
      if (!jobId) {
        await delay(2000);
        continue;
      }
      await processRenderJob(jobId);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('Worker error', err);
      await delay(2000);
    }
  }
};

loop().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Worker fatal', err);
  process.exit(1);
});
