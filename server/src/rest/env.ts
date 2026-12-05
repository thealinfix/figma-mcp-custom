import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";

const TOKEN_NAMES = ["FIGMA_PAT", "FIGMA_TOKEN", "FIGMA_API_TOKEN"];
// src/rest and dist/rest are both three levels below the checkout root.
const REPO_ENV = new URL("../../../.env", import.meta.url);

function pickToken(env: NodeJS.Dict<string>): string | undefined {
  for (const name of TOKEN_NAMES) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

async function readToken(): Promise<string | undefined> {
  const fromEnv = pickToken(process.env);
  if (fromEnv) return fromEnv;
  const files = [
    process.env.FIGMA_MCP_ENV_FILE?.trim(),
    REPO_ENV,
    join(homedir(), ".config", "figma-mcp-custom", ".env"),
  ];
  for (const file of files) {
    if (!file) continue;
    try {
      const token = pickToken(parseEnv(await fs.readFile(file, "utf8")));
      if (token) return token;
    } catch (err) {
      if (err instanceof Error && "code" in err && err.code === "ENOENT") continue;
      throw new Error("Could not read a local Figma .env file. Check its format and permissions.");
    }
  }
  return undefined;
}

export async function hasFigmaPat(): Promise<boolean> {
  return Boolean(await readToken());
}

/** Apply the credential in place; return only a cache partition, never the PAT. */
export async function applyFigmaAuth(headers: Headers): Promise<string> {
  const token = await readToken();
  if (!token) {
    throw new Error(
      "Figma PAT is not configured. Set FIGMA_PAT in the server environment or a local .env file."
    );
  }
  try {
    headers.set("X-Figma-Token", token);
  } catch {
    throw new Error("Figma PAT has an invalid format. Check the FIGMA_PAT configuration.");
  }
  return createHash("sha256").update(token).digest("hex");
}
