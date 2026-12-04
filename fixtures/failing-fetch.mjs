globalThis.fetch = () => Promise.reject(new Error("offline"));
