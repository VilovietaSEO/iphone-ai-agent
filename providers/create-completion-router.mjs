export function createCompletionRouter({ defaultProvider, clients }) {
  return async (messages, tools, { provider = defaultProvider, ...options } = {}) => {
    const complete = Object.hasOwn(clients, provider) ? clients[provider] : undefined;
    if (typeof complete !== "function") {
      throw Object.assign(new Error("The selected model provider is not configured."), { code: "PROVIDER_NOT_CONFIGURED" });
    }
    return complete(messages, tools, options);
  };
}
