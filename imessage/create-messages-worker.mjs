import { createWorker } from "../worker/create-worker.mjs";
import { executiveReplyPrefix } from "./routing.mjs";

const bubble = 650;

function pieces(paragraph) {
  if (paragraph.length <= bubble) return [paragraph];
  const parts = [];
  let current = "";
  const add = (unit, joiner) => {
    if (current && (current + joiner + unit).length > bubble) {
      parts.push(current);
      current = "";
    }
    current = current ? current + joiner + unit : unit;
  };
  for (const sentence of paragraph.split(/(?<=[.!?]["”’)]*)\s+(?=\S)/)) {
    if (sentence.length <= bubble) add(sentence, " ");
    else for (const word of sentence.split(/\s+/)) for (const chunk of word.match(new RegExp(`.{1,${bubble}}`, "gs"))) add(chunk, " ");
  }
  if (current) parts.push(current);
  return parts;
}

function bubbles(body) {
  const texts = [];
  const paragraphs = body.split(/\n\s*\n/).map(item => item.trim()).filter(Boolean)
    .filter((item, index, all) => index === 0 || item.replace(/\s+/g, " ") !== all[index - 1].replace(/\s+/g, " "));
  for (const part of paragraphs.flatMap(pieces)) {
    if (texts.length && (texts.at(-1) + "\n\n" + part).length <= bubble) texts[texts.length - 1] += "\n\n" + part;
    else texts.push(part);
  }
  return texts;
}

export function formatDelivery(body) {
  if (typeof body !== "string") {
    return [{ text: body.caption?.trim() || `${body.title} is attached.`, attachment: body }];
  }
  const texts = bubbles(body);
  if (texts.length <= 3) return texts.map(text => ({ text }));
  return [{ text: `${texts[0]}\n\nThe full version is attached.`, attachment: {
    title: "iPhone AI Agent", markdown: body, format: "pdf",
  } }];
}

export function createMessagesWorker({ send, react, presence, ...options }) {
  return createWorker({
    ...options,
    transport: {
      label: "Messages",
      send: ({ text, attachment }) => send(text ? executiveReplyPrefix + text : "", attachment),
      formatAnswer: formatDelivery,
      fitsText: text => bubbles(text).length <= 3,
      reactionFor({ chatId } = {}) {
        if (react && Number.isSafeInteger(chatId)) return reaction => react(chatId, reaction);
      },
      presence,
    },
  });
}
