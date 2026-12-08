import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JIRA_SERVER } from "@michaelhelvey/hellstack-jira";
import opencodeCliConfig from "@michaelhelvey/hellstack-opencode/cli.json" with { type: "json" };
import opencodeConfig from "@michaelhelvey/hellstack-opencode/opencode.json" with { type: "json" };
import { PACKAGE_DIR as PI_PACKAGE_DIR } from "@michaelhelvey/hellstack-pi/build";
import piSettings from "@michaelhelvey/hellstack-pi/settings.json" with { type: "json" };
import type { Schema } from "effect";

/** A JSON config value. Setup deep merges it into the config file of the user. */
export type JsonObject = Schema.JsonObject;

/** A coding agent harness that setup installs the agent into. */
export interface Harness {
  readonly name: string;
  /** The user config folder of the harness. Setup writes `AGENTS.md` and `skills` here. */
  readonly dir: string;
  /** The config files in `dir`, by file name, with the values that setup deep merges into them. */
  readonly configs: Readonly<Record<string, JsonObject>>;
  /** Extra folders to install, by target name, with absolute source paths. */
  readonly directories: Readonly<Record<string, string>>;
  /**
   * Environment variables for the harness's background service. Setup applies a value only when the
   * service does not already have it.
   */
  readonly serviceEnv?: Readonly<Record<string, string>>;
}

/** An MCP server that a harness starts as a local process on stdin and stdout. */
export interface LocalServer {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  /** What the server offers, in a sentence. */
  readonly description: string;
}

/** The MCP servers of hellstack, by name. Bun at `bun` runs them. */
export const localServers = (bun: string): Readonly<Record<string, LocalServer>> => ({
  [JIRA_SERVER.name]: {
    command: bun,
    args: [JIRA_SERVER.entry],
    description: JIRA_SERVER.description,
  },
});

const OPENCODE_PACKAGE_DIR = path.dirname(
  fileURLToPath(import.meta.resolve("@michaelhelvey/hellstack-opencode/opencode.json")),
);

const mapValues = <A, B>(record: Readonly<Record<string, A>>, f: (value: A) => B) =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, f(value)]));

/**
 * Pi: the hellstack pi package and its settings in `settings.json`, and the MCP servers in
 * `mcp.json`. Pi gives MCP tools `codemode` exposure, so they cost no context.
 *
 * @example
 * ```ts
 * pi("/Users/me/.pi/agent", localServers(process.execPath)).configs["mcp.json"];
 * ```
 */
export const pi = (dir: string, servers: Readonly<Record<string, LocalServer>>): Harness => ({
  name: "pi",
  dir,
  directories: {},
  configs: {
    "settings.json": { ...piSettings, packages: [...piSettings.packages, PI_PACKAGE_DIR] },
    "mcp.json": {
      mcpServers: mapValues(servers, (server) => ({
        command: server.command,
        args: [...server.args],
        description: server.description,
      })),
    },
  },
});

const CLAUDE_FALLBACKS = [
  path.join(os.homedir(), ".local", "bin", "claude"),
  "/opt/homebrew/bin/claude",
  "/usr/local/bin/claude",
];

/**
 * Resolves the Claude Code executable for this machine. The native installer puts it under the
 * current user's home, which differs on every machine, so setup resolves it here rather than
 * committing a path.
 */
const resolveClaude = (): string | undefined =>
  [process.env.OPENCODE_CLAUDE_PATH, Bun.which("claude"), ...CLAUDE_FALLBACKS]
    .filter((candidate): candidate is string => typeof candidate === "string" && candidate !== "")
    .find((candidate) => existsSync(candidate));

/**
 * OpenCode: the hellstack config and the MCP servers in `opencode.json`, and the TUI settings in
 * `cli.json`, and the custom agents and commands in `agents` and `commands`. OpenCode gives MCP tools
 * Code Mode exposure, so they cost no context.
 *
 * @example
 * ```ts
 * opencode("/Users/me/.config/opencode", localServers(process.execPath)).configs["opencode.json"];
 * ```
 */
export const opencode = (dir: string, servers: Readonly<Record<string, LocalServer>>): Harness => {
  const claude = resolveClaude();
  return {
    name: "opencode",
    dir,
    directories: {
      agents: path.join(OPENCODE_PACKAGE_DIR, "agents"),
      commands: path.join(OPENCODE_PACKAGE_DIR, "commands"),
    },
    serviceEnv: claude === undefined ? {} : { OPENCODE_CLAUDE_PATH: claude },
    configs: {
      "opencode.json": {
        ...opencodeConfig,
        mcp: {
          servers: mapValues(servers, (server) => ({
            type: "local",
            command: [server.command, ...server.args],
          })),
        },
      },
      "cli.json": opencodeCliConfig,
    },
  };
};
