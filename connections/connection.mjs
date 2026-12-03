import { z } from "zod";

export const connectionService = Object.freeze({ github: "github", vercel: "vercel", netlify: "netlify" });
export const connectionRoute = Object.freeze({ program: "program", token: "token", account: "account" });

export const connectedAccountSchema = z.strictObject({
  account: z.string().max(120).optional(),
  working: z.boolean(),
  canAct: z.boolean(),
  reads: z.array(z.string().max(80)).max(12),
  readsMore: z.boolean(),
});

export const programFactsSchema = z.strictObject({
  service: z.enum(Object.values(connectionService)),
  program: z.string().min(1).max(40),
  switchedOn: z.boolean(),
  installed: z.boolean(),
  folder: z.string().max(300).optional(),
  signedIn: z.boolean().nullable(),
  account: z.string().max(80).optional(),
  tokenRoute: z.boolean(),
  accounts: z.array(connectedAccountSchema).max(10),
  accountsRead: z.boolean(),
});

export const connectionSchema = z.strictObject({
  service: z.enum(Object.values(connectionService)),
  routes: z.array(z.enum(Object.values(connectionRoute))).max(3),
  installed: z.boolean(),
  signedIn: z.boolean().nullable(),
  account: z.string().max(80).optional(),
  folder: z.string().max(300).optional(),
  connectedAccounts: z.array(connectedAccountSchema).max(10),
  sees: z.array(z.string().max(300)).max(4),
  next: z.string().min(1).max(400),
  note: z.string().max(200).optional(),
});

export const accountNote = "The program route is the account and programs this assistant itself runs as: a program the owner installed under their own Mac account is not visible there. The connected-account route is separate, and is read through the owner's connected accounts.";
