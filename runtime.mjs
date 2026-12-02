export { requestOpenRouterCompletion as requestImessageCompletion, defaultOpenRouterModel as imessageModel }
  from "./adapters/openrouter-client.mjs";

export {
  directSendArgs, executiveReplyPrefix, executiveTextPrefix, imessagePhonePattern,
} from "./imessage/routing.mjs";
