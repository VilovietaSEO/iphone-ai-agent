export const oneTimeLocationUse = "Keep a location shared for one request within that request. Do not carry the place, coordinates, or an inference about the owner’s whereabouts into standing memory, learned interests, background reviews, or unrelated work. Retain a lasting place preference only when the owner explicitly states it as lasting.";

// Match the editable footer of the bundled Share Area shortcut. It declares
// one-time handling, without proving who prepared it or where the owner is.
export const hasOneTimeArea = text =>
  /^Approximate area for this request only:[ \t]+[^\r\n]+\r?\n(?:Shortcut draft prepared at|Shared from Shortcuts at)[ \t]+[^\r\n]+/mu.test(text);
