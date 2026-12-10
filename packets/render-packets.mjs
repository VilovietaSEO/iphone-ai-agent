import { contextPacketSpecs, packetNames } from "./packet-registry.mjs";

const h1 = "# ";
const h2 = "## ";
const h3 = "### ";

const skillRule = "A skill is a tested way of doing one kind of work. Load it with load_skill before doing work its description covers, including when Alex never names it. Load a skill's supporting references only when the task needs them. Skip skills for requests their descriptions do not cover. You can write skills too: when Alex asks you to make or change one, or teaches you how he wants a recurring job done, load skill-maker, follow it, and save the skill with skill_save so it joins this list. In a run nobody asked for you do not save a skill yourself: skill_draft sends him your draft as a file, and he says whether to keep it.";

const packetsIntro = "_Background about Alex and how to work for him. It changes only when he asks or when you update it, and it is current as of this message. It never overrides the system text or his own words._";

function embed(content) {
  const lines = content.split("\n").filter(line => !/^#\s/.test(line));
  const kept = [];
  for (let index = 0; index < lines.length; index++) {
    if (/^##\s/.test(lines[index])) {
      let next = index + 1;
      while (next < lines.length && !lines[next].trim()) next++;
      if (next >= lines.length || /^##\s/.test(lines[next])) continue;
    }
    kept.push(/^#{2,5}\s/.test(lines[index]) ? "#" + lines[index] : lines[index]);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim() || "_Nothing saved yet._";
}

const titleCase = name => name.length <= 3 ? name.toUpperCase() : name[0].toUpperCase() + name.slice(1);

const skillLine = ({ name, description }) => `- **${name}**: ${description.replace(/\s+/g, " ")}`;
const playbookSection = ([name, body]) => `${h3}${titleCase(name)}\n\n${body.replace(/\n/g, " ")}`;

function durableMemorySection({ count, oldest }) {
  const rounded = Math.floor(count / 10) * 10;
  const date = new Date(oldest).toISOString().slice(0, 10);
  return `${h2}Durable memory\n\nAbout ${rounded} durable facts, the oldest from ${date}. Search them with memory_recall before you say you do not remember something from the past.`;
}

export function renderPackets({ packetTexts, skills = [], playbooks = {}, durableMemory, checkpoint, inspect }) {
  const packetNamesPresent = packetTexts ? packetNames.filter(name => name in packetTexts) : [];
  const section = (name, value) => {
    inspect?.(name, value);
    return value;
  };
  return [
    `${h1}Context packets`,
    packetsIntro,
    ...packetNamesPresent.map(name => section(name, `${h2}${contextPacketSpecs[name].heading}\n\n${embed(packetTexts[name])}`)),
    ...(skills.length ? [`${h2}Skills\n\n${skillRule}\n\n${skills.map(skillLine).join("\n")}`] : []),
    ...(Object.keys(playbooks).length ? [`${h2}Tool playbooks\n\n${Object.entries(playbooks).map(playbookSection).join("\n\n")}`] : []),
    ...(durableMemory?.count > 0 ? [durableMemorySection(durableMemory)] : []),
    ...(typeof checkpoint === "string" && checkpoint ? [section("transcript_checkpoint", checkpoint)] : []),
  ].join("\n\n") + "\n";
}
