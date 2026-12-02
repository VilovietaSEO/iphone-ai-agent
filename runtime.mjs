export { requestOpenRouterCompletion as requestImessageCompletion, defaultOpenRouterModel as imessageModel }
  from "./adapters/openrouter-client.mjs";

export {
  directSendArgs, executiveReplyPrefix, executiveTextPrefix, explicitReviewsRoute, imessagePhonePattern,
} from "./imessage/routing.mjs";
