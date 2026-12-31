import { and, eq } from "drizzle-orm";
import {
  type Categories,
  categories,
  type Subcategories,
  subcategories,
} from "../db/schema.js";
import type {
  ChatInputCommandInteraction,
  StringSelectMenuInteraction,
  AutocompleteInteraction,
} from "discord.js";
import {
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ActionRowBuilder,
  ComponentType,
  type CacheType,
  MessageFlags,
} from "discord.js";
import { reply } from "./reply.js";

export const executeGetCategoryAndSubcategory = async (
  interaction: ChatInputCommandInteraction,
  search: string | null,
) => {
  let category: Categories | undefined;
  let subcategory: Subcategories | undefined;

  if (search) {
    const subcategoryResult = await getSubcategoryById(interaction, search);
    subcategory = subcategoryResult[0];
    if (!subcategory) {
      await reply(interaction, "Subcategorie niet gevonden!");
      return;
    }
    const categoryResult = await getCategoryById(
      interaction,
      subcategory.category,
    );
    category = categoryResult[0];
    if (!category) {
      await reply(interaction, "Categorie niet gevonden!");
      return;
    }
  } else {
    category = await askCategory(interaction);
    if (!category) {
      await reply(interaction, "Categorie niet gevonden!");
      return;
    }
    subcategory = await askSubcategory(interaction, category);
    if (!subcategory) {
      await reply(interaction, "Subcategorie niet gevonden!");
      return;
    }
  }
  return { category, subcategory };
};

export const searchAutocomplete = async (
  interaction: AutocompleteInteraction<CacheType>,
) => {
  const search = interaction.options.getFocused();

  const results = await interaction.client.db
    .select({
      category: categories.name,
      subcategory: subcategories.name,
      value: subcategories.id,
    })
    .from(subcategories)
    .innerJoin(categories, eq(categories.id, subcategories.category))
    .where(
      and(
        eq(categories.guild, interaction.guildId!),
        eq(subcategories.guild, interaction.guildId!),
        eq(categories.archived, false),
        eq(subcategories.archived, false),
      ),
    );
  const choices = results.map((row) => ({
    name: `${row.category}: ${row.subcategory}`,
    value: row.value,
  }));
  const filtered = choices.filter((choice) =>
    choice.name.toLowerCase().includes(search.toLowerCase()),
  );
  await interaction.respond(filtered.slice(0, 25));
};

export const getSubcategoryById = async (
  interaction: ChatInputCommandInteraction,
  id: string,
) => {
  return await interaction.client.db
    .select()
    .from(subcategories)
    .where(
      and(
        eq(subcategories.guild, interaction.guildId!),
        eq(subcategories.archived, false),
        eq(subcategories.id, id),
      ),
    );
};

export const getCategoryById = async (
  interaction: ChatInputCommandInteraction,
  id: string,
) => {
  return await interaction.client.db
    .select()
    .from(categories)
    .where(
      and(
        eq(categories.guild, interaction.guildId!),
        eq(categories.archived, false),
        eq(categories.id, id),
      ),
    );
};

export const askCategory = async (interaction: ChatInputCommandInteraction) => {
  const allCategoriesResult = await interaction.client.db
    .selectDistinct({ category: categories })
    .from(categories)
    .innerJoin(subcategories, eq(subcategories.category, categories.id))
    .where(
      and(
        eq(categories.guild, interaction.guildId!),
        eq(categories.archived, false),
        eq(subcategories.guild, interaction.guildId!),
        eq(subcategories.archived, false),
      ),
    );

  if (!allCategoriesResult.length) return;
  const select = new StringSelectMenuBuilder()
    .setCustomId("category_select")
    .setPlaceholder("Selecteer een categorie")
    .addOptions(
      allCategoriesResult.map(({ category }) => {
        return new StringSelectMenuOptionBuilder()
          .setLabel(category.name)
          .setValue(category.id);
      }),
    );

  const categoryRow =
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);

  const categoryReply = await interaction.reply({
    content: "Onder welke categorie wil je deze gebeurtenis toevoegen?",
    components: [categoryRow],
    flags: MessageFlags.Ephemeral,
  });

  let categoryConfirmation: StringSelectMenuInteraction;

  try {
    categoryConfirmation = await categoryReply.awaitMessageComponent({
      componentType: ComponentType.StringSelect,
      filter: (i) => i.user.id === interaction.user.id,
      time: 60_000,
    });
    await categoryConfirmation.deferUpdate();
  } catch {
    await categoryReply.delete();
    await interaction.followUp({
      content: "Je hebt niet binnen een minuut gekozen. Probeer het opnieuw.",
      components: [],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await categoryReply.delete();

  return allCategoriesResult.find(
    ({ category }) => category.id === categoryConfirmation.values[0],
  )?.category;
};

export const askSubcategory = async (
  interaction: ChatInputCommandInteraction,
  category: Categories,
) => {
  const allSubcategoriesResult = await interaction.client.db
    .select()
    .from(subcategories)
    .where(
      and(
        eq(subcategories.guild, interaction.guildId!),
        eq(subcategories.archived, false),
        eq(subcategories.category, category.id),
      ),
    );

  if (!allSubcategoriesResult.length) return;
  const subcategorySelect = new StringSelectMenuBuilder()
    .setCustomId("subcategory_select")
    .setPlaceholder("Selecteer een subcategorie")
    .addOptions(
      allSubcategoriesResult.map((subcategory) => {
        return new StringSelectMenuOptionBuilder()
          .setLabel(subcategory.name)
          .setValue(subcategory.id);
      }),
    );

  const subcategoryRow =
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      subcategorySelect,
    );

  const subcategoryReply = await interaction.followUp({
    content: "Onder welke subcategorie wil je deze gebeurtenis toevoegen?",
    components: [subcategoryRow],
    flags: MessageFlags.Ephemeral,
  });

  let subcategoryConfirmation: StringSelectMenuInteraction;

  try {
    subcategoryConfirmation =
      await subcategoryReply.awaitMessageComponent<ComponentType.StringSelect>({
        componentType: ComponentType.StringSelect,
        filter: (i) => i.user.id === interaction.user.id,
        time: 60_000,
      });
    await subcategoryConfirmation.deferUpdate();
  } catch {
    await interaction.deleteReply(subcategoryReply);
    await interaction.followUp({
      content: "Je hebt niet binnen een minuut gekozen. Probeer het opnieuw.",
      components: [],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deleteReply(subcategoryReply);

  return (
    await getSubcategoryById(interaction, subcategoryConfirmation.values[0]!)
  )[0];
};

export async function categoryAutocomplete(
  interaction: AutocompleteInteraction,
) {
  const search = interaction.options.getFocused().toLowerCase();
  const choices = await interaction.client.db
    .select({ name: categories.name, value: categories.id })
    .from(categories)
    .where(
      and(
        eq(categories.guild, interaction.guildId!),
        eq(categories.archived, false),
      ),
    );
  await interaction.respond(
    choices
      .filter((row) => row.name.toLowerCase().startsWith(search))
      .slice(0, 25),
  );
}
