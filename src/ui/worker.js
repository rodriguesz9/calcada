import { layStones } from '../engine/index.js';

onmessage = ({ data }) => {
  let last = 0;
  try {
    const result = layStones({
      ...data,
      onProgress(p) {
        if (p - last < 0.02) return;
        last = p;
        postMessage({ type: 'progress', value: p });
      },
    });
    postMessage({ type: 'done', result });
  } catch (error) {
    postMessage({ type: 'error', message: String(error?.message ?? error) });
  }
};
