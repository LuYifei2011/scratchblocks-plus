import { jest } from "@jest/globals"
import { createCanvas } from "@napi-rs/canvas"
import { DOMImplementation, DOMParser, XMLSerializer } from "@xmldom/xmldom"
import init from "../index.js"
import * as ssr from "../node-ssr.js"
import { blocksById, hasCategoryName } from "../syntax/blocks.js"
import { makeStyleString } from "../scratch3/index.js"

function makeAPI() {
  const document = new DOMImplementation().createDocument(
    "http://www.w3.org/1999/xhtml",
    "html",
    null,
  )
  document.head = document.createElement("head")
  document.documentElement.appendChild(document.head)
  const createElement = document.createElement.bind(document)
  document.createElement = tag =>
    tag === "canvas" ? createCanvas(300, 150) : createElement(tag)
  return init({ document, DOMParser, XMLSerializer })
}

function manifest(id) {
  return {
    id,
    blocks: {
      greet: { spec: `${id} hello %1`, inputs: ["%s"], shape: "stack" },
    },
  }
}

function first(api, source, languages = ["en"]) {
  return api.parse(source, { languages }).scripts[0].blocks[0]
}

function locale() {
  // A fresh language pack, without derived lookup tables or extension commands.
  return {
    commands: {},
    aliases: {},
    dropdowns: {},
    definePrefix: ["define"],
    defineSuffix: [],
    math: [],
    ignorelt: [],
    osis: [],
    microbitWhen: [],
    soundEffects: [],
    faceParts: [],
  }
}

const artwork = {
  width: 24,
  height: 24,
  source: {
    type: "image",
    data: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E",
  },
}

test("one call registers canonical English, aliases, defaults and namespaced IDs", () => {
  const api = makeAPI()
  const definition = manifest("unifiedHello")
  definition.blocks.greet.aliases = ["unified hi %1"]
  definition.category = { aliases: ["unifiedAlias"] }
  const result = api.registerExtension(definition)
  expect(result).toEqual({
    id: "unifiedHello",
    name: "unifiedHello",
    blockIds: ["unifiedHello.greet"],
  })
  expect(first(api, "unifiedHello hello [world]").info.id).toBe(
    "unifiedHello.greet",
  )
  expect(first(api, "unified hi [world]").info.id).toBe("unifiedHello.greet")
  expect(first(api, "unknown block :: unifiedAlias").info.category).toBe(
    "unifiedHello",
  )
  for (const style of [
    "scratch2",
    "scratch3",
    "scratch3-high-contrast",
    "scratch3-outline",
  ]) {
    const view = api.newView(api.parse("unifiedHello hello [world]"), { style })
    view.render()
    expect(view.exportSVGString()).toContain("unifiedHello")
  }
})

test("translations survive delayed loads, equivalent locale codes and fresh pack reloads", () => {
  const api = makeAPI()
  const definition = manifest("deferredLocale")
  definition.translations = {
    "test-CN": { greet: { spec: "延期问候 %1", aliases: ["延期招呼 %1"] } },
  }
  api.registerExtension(definition)
  expect(api.allLanguages.test_CN).toBeUndefined()
  // Mutating caller-owned metadata must not change saved translations.
  definition.translations["test-CN"].greet.aliases.push("unexpected %1")
  for (let i = 0; i < 2; i++) {
    api.loadLanguages({ test_CN: locale() })
    expect(first(api, "延期问候 [世界]", ["test_CN"]).info.id).toBe(
      "deferredLocale.greet",
    )
    expect(first(api, "延期招呼 [世界]", ["test_CN"]).info.id).toBe(
      "deferredLocale.greet",
    )
    expect(
      first(api, "unexpected [world]", ["test_CN"]).info.id,
    ).toBeUndefined()
    expect(
      api.allLanguages.test_CN.nativeAliases["deferredLocale.greet"],
    ).toEqual(["延期招呼 %1"])
  }
})

test("applies translations to languages already loaded and preserves reordered inputs", () => {
  const api = makeAPI()
  api.loadLanguages({ test_reorder: locale() })
  api.registerExtension({
    id: "reorderLocale",
    blocks: {
      pair: {
        spec: "unified pair %1 with %2",
        inputs: ["%s", "%n"],
        shape: "stack",
      },
    },
    translations: { "test-reorder": { pair: "统一先 %2 再 %1" } },
  })
  const doc = api.parse("unified pair [hello] with (5)")
  doc.translate(api.allLanguages.test_reorder)
  expect(doc.stringify()).toBe("统一先 (5) 再 [hello]")
})

test("fresh English packs retain canonical extension specs and aliases", () => {
  const api = makeAPI()
  const original = api.allLanguages.en
  const freshEnglish = {
    ...original,
    commands: { ...original.commands },
    aliases: { ...original.aliases },
  }
  const definition = manifest("englishReload")
  definition.blocks.greet.aliases = ["reload alias %1"]
  api.registerExtension(definition)
  api.loadLanguages({ en: freshEnglish })
  expect(first(api, "englishReload hello [world]").info.id).toBe(
    "englishReload.greet",
  )
  expect(first(api, "reload alias [world]").info.id).toBe("englishReload.greet")
  expect(first(api, "move (10) steps").info.id).toBe("MOTION_MOVESTEPS")
})

test("refreshes installed styles once and does not rerender existing SVGs", () => {
  const api = makeAPI()
  api.appendStyles()
  const original = api.render(api.parse("unifiedStyle hello [world]"), {
    style: "scratch3",
  })
  const document = original.ownerDocument
  const lookup = jest.spyOn(document, "getElementById")
  api.registerExtension(manifest("unifiedStyle"))
  expect(lookup).toHaveBeenCalledTimes(2)
  lookup.mockRestore()
  expect(
    document.getElementById("scratchblocks-scratch3-style").textContent,
  ).toContain(".sb3-unifiedStyle")
  expect(
    original.getElementsByTagName("path").item(0).getAttribute("class"),
  ).not.toContain("unifiedStyle")
})

test("invalid late definitions leave icons, styles, categories and blocks untouched", () => {
  const api = makeAPI()
  const definition = manifest("atomicExtension")
  definition.icons = [
    { name: "atomicExtensionIcon", inline: true, scratch3: artwork },
  ]
  definition.category = { icon: "atomicExtensionIcon" }
  definition.blocks.bad = { shape: "stack", spec: "broken %2", inputs: ["%s"] }
  const css = makeStyleString()
  expect(() => api.registerExtension(definition)).toThrow(/each input/)
  expect(blocksById["atomicExtension.greet"]).toBeUndefined()
  expect(hasCategoryName("atomicExtension")).toBe(false)
  expect(api.Icon.icons.atomicExtensionIcon).toBeUndefined()
  expect(makeStyleString()).toBe(css)
  delete definition.blocks.bad
  expect(() => api.registerExtension(definition)).not.toThrow()
})

test("rejects duplicate extension, legacy category, block and icon IDs before mutation", () => {
  const api = makeAPI()
  api.registerExtension(manifest("duplicateUnified"))
  const css = makeStyleString()
  expect(() => api.registerExtension(manifest("duplicateUnified"))).toThrow(
    /already loaded/,
  )
  expect(makeStyleString()).toBe(css)
  api.registerCategory({ name: "legacyCategory" })
  expect(() => api.registerExtension(manifest("legacyCategory"))).toThrow(
    /category.*already exists/,
  )
  expect(() => api.registerExtension(manifest("motion"))).toThrow(
    /category.*already exists/,
  )
  api.registerBlock({
    id: "legacyBlock.greet",
    shape: "stack",
    category: "extension",
  })
  expect(() => api.registerExtension(manifest("legacyBlock"))).toThrow(
    /block.*already exists/,
  )
  api.registerIcon({ name: "legacyIcon", scratch3: artwork })
  const definition = manifest("legacyIconOwner")
  definition.icons = [{ name: "legacyIcon", scratch3: artwork }]
  expect(() => api.registerExtension(definition)).toThrow(
    /icon.*already exists/,
  )
  expect(hasCategoryName("legacyIconOwner")).toBe(false)
})

test.each([
  [{ category: { icon: "missingIcon" } }, /unknown category icon/],
  [{ category: { aliases: ["motion"] } }, /category alias/],
  [{ category: { styles: { scratch3: { primary: "red" } } } }, /hex color/],
  [{ translations: { fr: { unknown: "bonjour" } } }, /unknown block/],
  [{ translations: { en: { greet: "hello %1" } } }, /define English/],
  [{ translations: { fr: { greet: "bonjour %2" } } }, /each input/],
  [
    { blocks: { bad: { spec: "bad @unknownIcon", shape: "stack" } } },
    /unknown inline icon/,
  ],
  [
    { blocks: { bad: { spec: "bad %1", shape: "banana", inputs: ["%s"] } } },
    /unsupported shape/,
  ],
])("validates the whole manifest: %j", (invalid, error) => {
  const api = makeAPI()
  expect(() =>
    api.registerExtension({ ...manifest("invalidUnified"), ...invalid }),
  ).toThrow(error)
  expect(hasCategoryName("invalidUnified")).toBe(false)
})

test("inline icon aliases render across themes with artwork fallback", () => {
  const api = makeAPI()
  api.registerExtension({
    id: "unifiedImages",
    icons: [{ name: "unifiedInlineImage", inline: true, scratch3: artwork }],
    blocks: {
      compare: {
        spec: "unified @unifiedInlineImage %1 = @unifiedInlineImage %2",
        aliases: ["unified image %1 = image %2"],
        inputs: ["%s", "%s"],
        shape: "boolean",
      },
    },
  })
  for (const style of [
    "scratch2",
    "scratch3",
    "scratch3-high-contrast",
    "scratch3-outline",
  ]) {
    const doc = api.parse("<unified image [one] = image [two]>")
    expect(doc.scripts[0].blocks[0].info.id).toBe("unifiedImages.compare")
    const svg = api.render(doc, { style })
    expect(
      Array.from(svg.getElementsByTagName("use")).filter(el =>
        /unifiedInlineImage/.test(el.getAttribute("href")),
      ),
    ).toHaveLength(2)
  }
})

test("Node SSR exports registration and serializes custom categories and icons", () => {
  ssr.registerExtension({
    ...manifest("ssrUnified"),
    icons: [{ name: "ssrUnifiedIcon", scratch3: artwork }],
    category: { icon: "ssrUnifiedIcon" },
  })
  const svg = ssr.renderToSVGString("ssrUnified hello [world]")
  expect(svg).toContain("sb3-ssrUnified")
  expect(svg).toContain("#sb3-ssrUnifiedIcon")
  expect(typeof ssr.registerBlockTranslation).toBe("function")
})
