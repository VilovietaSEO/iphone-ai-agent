import { createHash } from "node:crypto";
import { callAdapter } from "./call-adapter.mjs";

export class CapabilityAdapterRegistry {
  #settings;
  #context;

  constructor(settings, { request = fetch, environment = {}, callMcpRead, log = () => {} } = {}) {
    this.#settings = settings;
    this.#context = { request, environment, callMcpRead, log };
  }

  bindingIdentity(capability) {
    const binding = this.#settings.bindings[capability];
    const adapterId = binding?.adapter ?? binding;
    if (typeof adapterId !== "string") return undefined;
    return createHash("sha256").update(JSON.stringify([binding, this.#settings.adapters[adapterId]])).digest("hex");
  }

  bind({ capability, output, projectionSchema, projectOutput, unavailable, timeoutMs }, builtIn) {
    const binding = this.#settings.bindings[capability];
    const adapterId = binding?.adapter ?? binding;
    if (adapterId === undefined) return builtIn;
    if (adapterId === null) return undefined;
    const adapter = this.#settings.adapters[adapterId];
    const projection = binding?.projection === undefined ? undefined : projectionSchema?.safeParse(binding.projection);
    if (typeof binding === "object" && !projection?.success) throw new Error(`Invalid ${capability} adapter projection.`);
    return async (input, { signal, timeoutMs: requestedTimeout = timeoutMs } = {}) => {
      const deadline = AbortSignal.timeout(Math.min(requestedTimeout, timeoutMs));
      const adapterSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
      try {
        adapterSignal.throwIfAborted();
        const rawOutput = await callAdapter(adapter, input, { ...this.#context, signal: adapterSignal, timeoutMs });
        adapterSignal.throwIfAborted();
        const outputParse = output.safeParse(projection ? projectOutput(rawOutput, projection.data) : rawOutput);
        if (outputParse.success) return { adapterId, output: outputParse.data };
        this.#context.log(`Capability adapter ${capability} (${adapterId}) returned an invalid response.`);
      } catch {
        this.#context.log(`Capability adapter ${capability} (${adapterId}) could not complete the read.`);
      }
      return unavailable();
    };
  }
}
