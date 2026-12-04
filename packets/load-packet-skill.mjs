import { loadSkill } from "../skill-system/skills.mjs";
import { packetSkillName } from "./packet-registry.mjs";

export const loadPacketSkill = packetName => loadSkill.run({ skill: packetSkillName(packetName) });
