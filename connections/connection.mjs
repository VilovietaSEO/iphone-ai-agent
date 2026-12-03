import { z } from "zod";

export const connectionService = Object.freeze({ github: "github", vercel: "vercel", netlify: "netlify" });
export const connectionRoute = Object.freeze({ program: "program", token: "token", both: "both", none: "none" });

export const programFactsSchema = z.strictObject({
  service: z.enum(Object.values(connectionService)),
  program: z.string().min(1).max(40),
  switchedOn: z.boolean(),
  installed: z.boolean(),
  folder: z.string().max(300).optional(),
  signedIn: z.boolean().nullable(),
  account: z.string().max(80).optional(),
  tokenRoute: z.boolean(),
});

export const connectionSchema = z.strictObject({
  service: z.enum(Object.values(connectionService)),
  route: z.enum(Object.values(connectionRoute)),
  installed: z.boolean(),
  signedIn: z.boolean().nullable(),
  account: z.string().max(80).optional(),
  folder: z.string().max(300).optional(),
  sees: z.array(z.string().max(300)).max(4),
  next: z.string().min(1).max(300),
});

export const accountNote = "These are the accounts and programs this assistant itself runs as. A program the owner installed under their own Mac account, or signed in to there, is not visible here.";
