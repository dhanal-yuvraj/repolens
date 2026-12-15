'use strict';

/** Simple counting semaphore used to cap concurrent upstream requests. */
function createSemaphore(max) {
  let active = 0;
  const queue = [];

  function release() {
    active -= 1;
    const next = queue.shift();
    if (next) next();
  }

  return async function run(task) {
    if (active >= max) {
      await new Promise((resolve) => queue.push(resolve));
    }
    active += 1;
    try {
      return await task();
    } finally {
      release();
    }
  };
}

module.exports = { createSemaphore };
