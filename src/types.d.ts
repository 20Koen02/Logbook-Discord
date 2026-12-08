import type {
  ApplicationCommandType,
  AutocompleteInteraction,
  Awaitable,
  ChatInputCommandInteraction,
  ClientEvents,
  Collection,
  SharedSlashCommand,
  MessageContextMenuCommandInteraction,
  ContextMenuCommandBuilder,
} from "discord.js";
import type { drizzle } from "drizzle-orm/libsql";

export type Command = SlashCommand | ContextMenuCommand;

export interface SlashCommand {
  type: ApplicationCommandType.ChatInput;
  command: SharedSlashCommand;
  execute: (interaction: ChatInputCommandInteraction) => Awaitable<void>;
  autocomplete?: (interaction: AutocompleteInteraction) => Awaitable<void>;
}

export interface ContextMenuCommand {
  type: ApplicationCommandType.Message;
  command: ContextMenuCommandBuilder;
  execute: (
    interaction: MessageContextMenuCommandInteraction,
  ) => Awaitable<void>;
}

export interface BotEvent<K extends keyof ClientEvents = keyof ClientEvents> {
  name: K;
  once?: boolean;
  execute: (...args: ClientEvents[K]) => Awaitable<void>;
}

declare module "discord.js" {
  export interface Client {
    commands: Collection<string, Command>;
    db: ReturnType<typeof drizzle>;
  }
}
