// Share only overlapping identical reads. No settled value or TTL cache is retained.
const createSingleFlight = () => {
  const pending = new Map();
  return (key, read) => {
    if (pending.has(key)) return pending.get(key);
    const result = Promise.resolve().then(read);
    pending.set(key, result);
    const clear = () => { if (pending.get(key) === result) pending.delete(key); };
    result.then(clear, clear);
    return result;
  };
};
module.exports = { createSingleFlight };
