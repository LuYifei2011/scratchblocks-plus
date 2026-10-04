import { Icon } from "./syntax/model.js"
import {
  blocksById,
  hasCategoryName,
  normalizeLanguageCode,
  registerBlock,
  registerExtensionTranslations,
} from "./syntax/blocks.js"

const registeredExtensions = new Set()
const identifier = /^[A-Za-z0-9_-]+$/
const hexColor = /^#(?:[\da-f]{3}|[\da-f]{6})$/i
const shapes = new Set([
  "stack",
  "cap",
  "hat",
  "cat",
  "reporter",
  "boolean",
  "ring",
  "c-block",
  "c-block cap",
])

function check(condition, message) {
  if (!condition) {
    throw new Error(`Invalid extension: ${message}`)
  }
}

function record(value, label) {
  check(
    value && typeof value === "object" && !Array.isArray(value),
    `${label} must be an object`,
  )
  return value
}

function strings(value, label) {
  check(
    Array.isArray(value) &&
      value.every(item => typeof item === "string" && item.trim()),
    `${label} must be an array of nonempty strings`,
  )
  return [...new Set(value)]
}

function color(value, label) {
  check(
    typeof value === "string" && hexColor.test(value),
    `${label} must be a hex color`,
  )
  return value
}

function palette(value, label) {
  record(value, label)
  return Object.fromEntries(
    ["primary", "secondary", "tertiary"].map(key => [
      key,
      color(value[key], `${label}.${key}`),
    ]),
  )
}

function iconStyle(value, label) {
  record(value, label)
  for (const key of ["width", "height"]) {
    check(
      Number.isFinite(value[key]) && value[key] > 0,
      `${label}.${key} must be positive`,
    )
  }
  check(
    value.dy === undefined || Number.isFinite(value.dy),
    `${label}.dy must be finite`,
  )
  const source = record(value.source, `${label}.source`)
  check(
    ["image", "svg"].includes(source.type),
    `${label}.source.type must be image or svg`,
  )
  check(
    typeof source.data === "string" && source.data.trim(),
    `${label}.source.data must be nonempty`,
  )
  return {
    width: value.width,
    height: value.height,
    dy: value.dy,
    source: { type: source.type, data: source.data },
  }
}

// Preflight the entire manifest before touching any shared syntax/render state.
function prepare(manifest, hasIcon) {
  record(manifest, "manifest")
  const { id } = manifest
  check(
    typeof id === "string" && identifier.test(id),
    "id must contain only letters, numbers, underscores, or hyphens",
  )
  check(!registeredExtensions.has(id), `extension '${id}' is already loaded`)
  check(!hasCategoryName(id), `category '${id}' already exists`)
  check(
    manifest.name === undefined ||
      (typeof manifest.name === "string" && manifest.name.trim()),
    "name must be nonempty",
  )

  const icons = []
  const iconNames = new Set()
  const inlineIcons = new Set(Object.keys(Icon.icons))
  check(
    manifest.icons === undefined || Array.isArray(manifest.icons),
    "icons must be an array",
  )
  for (const icon of manifest.icons || []) {
    record(icon, "icon")
    check(
      typeof icon.name === "string" && /^[A-Za-z]+$/.test(icon.name),
      "icon names must contain only letters",
    )
    check(
      !iconNames.has(icon.name) &&
        !hasIcon(icon.name) &&
        !Object.hasOwn(Icon.icons, icon.name),
      `icon '${icon.name}' already exists`,
    )
    check(
      icon.inline === undefined || typeof icon.inline === "boolean",
      `icon '${icon.name}'.inline must be boolean`,
    )
    check(
      icon.scratch2 || icon.scratch3,
      `icon '${icon.name}' needs scratch2 or scratch3 artwork`,
    )
    const s2 = iconStyle(
      icon.scratch2 || icon.scratch3,
      `${icon.name}.scratch2`,
    )
    const s3 = iconStyle(
      icon.scratch3 || icon.scratch2,
      `${icon.name}.scratch3`,
    )
    const hc =
      icon.scratch3HighContrast === undefined
        ? undefined
        : iconStyle(
            icon.scratch3HighContrast,
            `${icon.name}.scratch3HighContrast`,
          )
    check(
      !hc ||
        (hc.width === s3.width &&
          hc.height === s3.height &&
          (hc.dy || 0) === (s3.dy || 0)),
      `icon '${icon.name}' must use the same Scratch 3 dimensions in high contrast`,
    )
    icons.push({
      name: icon.name,
      inline: icon.inline,
      scratch2: s2,
      scratch3: s3,
      scratch3HighContrast: hc,
    })
    iconNames.add(icon.name)
    if (icon.inline) {
      inlineIcons.add(icon.name)
    }
  }

  const category = record(manifest.category ?? {}, "category")
  // One extension owns one category; block keys are always local opcodes.
  check(
    category.name === undefined,
    "category.name is derived from the extension id",
  )
  check(
    category.icon === undefined ||
      (typeof category.icon === "string" &&
        (iconNames.has(category.icon) || hasIcon(category.icon))),
    `unknown category icon '${category.icon}'`,
  )
  const aliases = strings(category.aliases ?? [], "category.aliases")
  for (const alias of aliases) {
    check(
      identifier.test(alias) && alias !== id && !hasCategoryName(alias),
      `category alias '${alias}' is invalid or already exists`,
    )
  }
  const rawStyles = record(category.styles ?? {}, "category.styles")
  const allowedStyles = [
    "scratch2",
    "scratch3",
    "scratch3HighContrast",
    "scratch3Outline",
  ]
  for (const key of Object.keys(rawStyles)) {
    check(allowedStyles.includes(key), `unknown category style '${key}'`)
  }
  const s3 = palette(
    rawStyles.scratch3 ?? {
      primary: "#0fbd8c",
      secondary: "#0da57a",
      tertiary: "#0b8e69",
    },
    "scratch3",
  )
  const styles = {
    scratch2: color(rawStyles.scratch2 ?? s3.primary, "scratch2"),
    scratch3: s3,
    scratch3HighContrast: palette(
      rawStyles.scratch3HighContrast ?? s3,
      "scratch3HighContrast",
    ),
    scratch3Outline: palette(
      rawStyles.scratch3Outline ?? {
        primary: "#fff",
        secondary: "#f5f7fa",
        tertiary: s3.tertiary,
      },
      "scratch3Outline",
    ),
  }

  function translation(value, inputCount, label) {
    const entry =
      typeof value === "string" ? { spec: value } : record(value, label)
    const aliases = strings(entry.aliases ?? [], `${label}.aliases`)
    for (const spec of [entry.spec, ...aliases]) {
      check(
        typeof spec === "string" && spec.trim(),
        `${label}.spec must be nonempty`,
      )
      const inputs = spec.match(/%[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)?/g) || []
      check(
        inputs.length === inputCount &&
          new Set(inputs).size === inputCount &&
          inputs.every(
            token =>
              /^%[1-9]$/.test(token) && Number(token.slice(1)) <= inputCount,
          ),
        `${label} must contain each input %1 through %${inputCount} exactly once`,
      )
      for (const match of spec.matchAll(/@([A-Za-z0-9_-]+)/g)) {
        check(
          inlineIcons.has(match[1]),
          `${label} references unknown inline icon '${match[1]}'`,
        )
      }
    }
    return { spec: entry.spec, aliases }
  }

  const definitions = record(manifest.blocks, "blocks")
  const blocks = []
  const translations = new Map([["en", new Map()]])
  for (const [opcode, value] of Object.entries(definitions)) {
    check(identifier.test(opcode), `invalid block key '${opcode}'`)
    record(value, `block '${opcode}'`)
    check(
      value.id === undefined && value.category === undefined,
      `block '${opcode}' id and category are derived from the extension id`,
    )
    const blockId = `${id}.${opcode}`
    check(
      !Object.hasOwn(blocksById, blockId),
      `block '${blockId}' already exists`,
    )
    check(
      shapes.has(value.shape),
      `unsupported shape '${value.shape}' for '${opcode}'`,
    )
    check(
      value.hasLoopArrow === undefined ||
        typeof value.hasLoopArrow === "boolean",
      `${opcode}.hasLoopArrow must be boolean`,
    )
    const inputs = value.inputs ?? []
    check(
      Array.isArray(inputs) &&
        inputs.length <= 9 &&
        inputs.every(
          input =>
            typeof input === "string" &&
            /^%[A-Za-z](?:\.[A-Za-z0-9]+)?$/.test(input),
        ),
      `${opcode}.inputs must contain up to nine input types such as %s or %n`,
    )
    const english = translation(value, inputs.length, opcode)
    blocks.push({
      id: blockId,
      category: id,
      spec: english.spec,
      inputs: [...inputs],
      shape: value.shape,
      hasLoopArrow: value.hasLoopArrow,
    })
    translations.get("en").set(blockId, english)
  }
  check(blocks.length > 0, "blocks must not be empty")
  for (const [language, values] of Object.entries(
    record(manifest.translations ?? {}, "translations"),
  )) {
    check(
      /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/.test(language),
      `invalid language '${language}'`,
    )
    const code = normalizeLanguageCode(language)
    check(
      !translations.has(code),
      `duplicate language '${language}'; define English with block spec and aliases`,
    )
    const localized = new Map()
    for (const [opcode, value] of Object.entries(
      record(values, `translations.${language}`),
    )) {
      const block = blocks.find(block => block.id === `${id}.${opcode}`)
      check(
        block,
        `translations.${language} references unknown block '${opcode}'`,
      )
      localized.set(
        block.id,
        translation(value, block.inputs.length, `${language}.${opcode}`),
      )
    }
    translations.set(code, localized)
  }
  return {
    id,
    name: manifest.name ?? id,
    icons,
    category: { name: id, icon: category.icon, aliases, styles },
    blocks,
    translations,
  }
}

export function createExtensionRegistrar({
  registerIcon,
  registerCategory,
  updateStyles,
  hasIcon,
}) {
  return manifest => {
    const extension = prepare(manifest, hasIcon)
    for (const icon of extension.icons) {
      registerIcon(icon)
    }
    registerCategory(extension.category)
    for (const block of extension.blocks) {
      registerBlock(block)
    }
    registerExtensionTranslations(extension.translations)
    registeredExtensions.add(extension.id)
    updateStyles()
    return {
      id: extension.id,
      name: extension.name,
      blockIds: extension.blocks.map(block => block.id),
    }
  }
}
