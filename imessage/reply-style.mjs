const emoji = /(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{1,2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*)*)/gu;

export function replyStyle(text) {
  return text.replace(emoji, "").replace(/[ \t]*—[ \t]*/gu, ", ")
    .replace(/[ \t]{2,}/gu, " ").replace(/ +([,.!?])/gu, "$1").trim();
}
