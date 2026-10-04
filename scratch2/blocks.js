import {
  Label,
  Icon,
  Input,
  Block,
  Comment,
  Glow,
  Script,
  Document,
  extensions,
  movedExtensions,
  aliasExtensions,
} from "../syntax/index.js"

import SVG from "./draw.js"

import style from "./style.js"
const {
  defaultFontFamily,
  makeStyle,
  makeIcons,
  darkRect,
  bevelFilter,
  darkFilter,
} = style

// to be compatible with node.js xmldom
function addClass(el, className) {
  if (el.classList) {
    el.classList.add(className)
  } else {
    const current = el.getAttribute("class") || ""
    const classes = current.split(/\s+/).filter(Boolean)
    if (!classes.includes(className)) {
      classes.push(className)
      el.setAttribute("class", classes.join(" "))
    }
  }
}

function setNodeId(el, node) {
  if (node.id != null) {
    SVG.setProps(el, { "data-sb-id": node.id })
  }
  return el
}

function hideElement(el, hidden) {
  if (hidden === true) {
    SVG.setProps(el, {
      visibility: "hidden",
      "aria-hidden": "true",
    })
  }
  return el
}

function isNodeHidden(node) {
  if (node.isBlock) {
    return node.hidden === true
  }
  if (node.isGlow) {
    return isNodeHidden(node.child)
  }
  if (node.isScript) {
    return node.blocks.length > 0 && node.blocks.every(isNodeHidden)
  }
  return false
}

function elementsWithAttribute(root, attribute) {
  if (root.querySelectorAll) {
    return root.querySelectorAll(`[${attribute}]`)
  }
  if (root.getElementsByTagName) {
    return Array.from(root.getElementsByTagName("*")).filter(el =>
      el.hasAttribute(attribute),
    )
  }
  return []
}

export class LabelView {
  constructor(label, options) {
    Object.assign(this, label)

    this.fontFamily =
      typeof options?.fontFamily === "string"
        ? options.fontFamily.trim() || null
        : null

    this.el = null
    this.height = 12
    this.metrics = null
    this.x = 0
  }

  get isLabel() {
    return true
  }

  draw() {
    return this.el
  }

  get width() {
    return this.metrics.width
  }

  measure() {
    const value = this.value
    const cls = `sb-${this.cls}`
    this.el = SVG.text(0, 10, value, {
      class: `sb-label ${cls}`,
      style: this.fontFamily ? `font-family: ${this.fontFamily}` : null,
    })

    const font = /comment-label/.test(this.cls)
      ? `bold 12px ${
          this.fontFamily || "Helvetica, Arial, DejaVu Sans, sans-serif"
        }`
      : /literal/.test(this.cls)
        ? `normal 9px ${this.fontFamily || defaultFontFamily}`
        : `bold 10px ${this.fontFamily || defaultFontFamily}`

    let cache = LabelView.metricsCache[cls]
    if (!cache) {
      cache = LabelView.metricsCache[cls] = Object.create(null)
    }
    let fontCache = cache[font]
    if (!fontCache) {
      fontCache = cache[font] = Object.create(null)
    }

    if (Object.hasOwnProperty.call(fontCache, value)) {
      this.metrics = fontCache[value]
    } else {
      this.metrics = fontCache[value] = LabelView.measure(value, font)
      // TODO: word-spacing? (fortunately it seems to have no effect!)
    }
  }

  static measure(value, font) {
    const context = LabelView.measuring
    context.font = font
    const textMetrics = context.measureText(value)
    const width = (textMetrics.width + 0.5) | 0
    return { width: width }
  }
}

LabelView.metricsCache = {}
LabelView.toMeasure = []

const customIcons = Object.create(null)
export function registerIconInfo(name, width, height, dy = 0) {
  customIcons[name] = { width, height, dy }
}

export function hasIcon(name) {
  return Object.hasOwn(IconView.icons, name)
}

class IconView {
  constructor(icon) {
    Object.assign(this, icon)

    const info = IconView.icons[this.name]
    if (!info) {
      throw new Error(`no info for icon: ${this.name}`)
    }
    Object.assign(this, info)
  }

  get isIcon() {
    return true
  }

  draw() {
    return SVG.symbol(`#${this.name}`, {
      width: this.width,
      height: this.height,
    })
  }

  static get icons() {
    return {
      greenFlag: { width: 20, height: 21, dy: -2 },
      stopSign: { width: 20, height: 20 },
      turnLeft: { width: 15, height: 12, dy: +1 },
      turnRight: { width: 15, height: 12, dy: +1 },
      loopArrow: { width: 14, height: 11 },
      addInput: { width: 4, height: 8 },
      delInput: { width: 4, height: 8 },
      list: { width: 12, height: 14 },
      ...customIcons,
    }
  }
}

class MatrixView {
  constructor(matrix) {
    Object.assign(this, matrix)
    this.x = 0

    if (this.rows && this.rows.length > 0) {
      const numRows = this.rows.length
      const numCols = this.rows[0].length

      // Calculate cell size based on target height and number of rows
      const cellSpacing = 0.5
      const targetHeight = 10 // Target height for matrix display (scratch2 text dropdown is 14, subtract padding)
      const availableHeight = targetHeight - (numRows - 1) * cellSpacing
      this.cellSize = Math.max(1, Math.floor(availableHeight / numRows))

      // Calculate actual rendered dimensions
      this.width = numCols * (this.cellSize + cellSpacing) - cellSpacing
      this.height = numRows * (this.cellSize + cellSpacing) - cellSpacing
    } else {
      this.width = 0
      this.height = 0
      this.cellSize = 0
    }
  }

  get isMatrix() {
    return true
  }

  measure() {
    // Already measured in constructor
  }

  draw(parent) {
    if (!this.rows || this.rows.length === 0) {
      return SVG.group([])
    }

    const cellSize = this.cellSize
    const cellSpacing = 0.5
    const totalCellSize = cellSize + cellSpacing
    const elements = []

    // Draw matrix cells
    for (let rowIdx = 0; rowIdx < this.rows.length; rowIdx++) {
      const row = this.rows[rowIdx]
      for (let colIdx = 0; colIdx < row.length; colIdx++) {
        const cell = row[colIdx]
        const x = colIdx * totalCellSize
        const y = rowIdx * totalCellSize

        const isFilled = cell === true

        // Use custom color or category-based styling
        const rect = SVG.el("rect", {
          x: x,
          y: y,
          width: cellSize,
          height: cellSize,
          "stroke-width": 0,
        })

        if (isFilled) {
          rect.setAttribute("fill", "#FFFFFF")
        } else {
          addClass(rect, `sb-${parent.info.category}`)
        }

        elements.push(rect)
      }
    }

    return SVG.group(elements)
  }
}

class InputView {
  constructor(input, options) {
    Object.assign(this, input)
    if (input.label) {
      this.label = newView(input.label, options)
    }
    // Create MatrixView if value is a Matrix
    if (input.value && input.value.isMatrix) {
      this.matrixView = new MatrixView(input.value)
    }

    this.x = 0
  }

  measure() {
    if (this.hasLabel) {
      this.label.measure()
    }
    if (this.matrixView) {
      this.matrixView.measure()
    }
  }

  static get shapes() {
    return {
      string: SVG.rect,
      number: SVG.roundedRect,
      "number-dropdown": SVG.roundedRect,
      color: SVG.rect,
      dropdown: SVG.rect,

      boolean: SVG.pointedRect,
      stack: SVG.stackRect,
      reporter: SVG.roundedRect,
    }
  }

  draw(parent) {
    let w
    let label
    let px

    // Check if this has a matrix view
    const hasMatrix = !!this.matrixView

    if (hasMatrix) {
      // Use same padding as text dropdowns for consistency
      px = 4
      const matrixWidth = this.matrixView.width
      w = matrixWidth + px + 4 // Left padding + right margin before arrow
      this.height = 14 // Fixed height matching scratch2 text dropdown
    } else if (this.hasLabel) {
      label = this.label.draw()
      w = Math.max(
        14,
        this.label.width +
          (this.shape === "string" || this.shape === "number-dropdown" ? 6 : 9),
      )
    } else {
      w = this.isInset ? 30 : this.isColor ? 13 : null
    }
    if (this.hasArrow) {
      w += 10
    }
    this.width = w

    const h = (this.height = hasMatrix
      ? 14
      : this.isRound || this.isColor
        ? 13
        : 14)

    // For matrix inputs, use rounded rect shape but with dropdown styling
    const shapeForRender = hasMatrix ? "number-dropdown" : this.shape
    let el = InputView.shapes[shapeForRender](w, h)

    if (this.isColor) {
      SVG.setProps(el, {
        fill: this.value,
      })
    } else if (this.isDarker || hasMatrix) {
      // Apply darkRect styling for dropdown-like appearance
      el = darkRect(w, h, parent.info.category, el)
      if (parent.info.color) {
        SVG.setProps(el, {
          fill: parent.info.color,
        })
      }
    }

    const result = SVG.group([
      SVG.setProps(el, {
        class: `sb-input sb-input-${hasMatrix ? "number-dropdown" : this.shape}`,
      }),
    ])

    // Render matrix content using MatrixView
    if (hasMatrix) {
      const matrixStartX = px
      const matrixStartY = (h - this.matrixView.height) / 2

      const matrixEl = this.matrixView.draw(parent)
      result.appendChild(SVG.move(matrixStartX, matrixStartY, matrixEl))
    }

    if (this.hasLabel) {
      const x = this.isRound ? 5 : 4
      result.appendChild(SVG.move(x, 0, label))
    }
    if (this.hasArrow) {
      const y = this.shape === "dropdown" ? 5 : 4
      result.appendChild(
        SVG.move(
          w - 10,
          y,
          SVG.polygon({
            points: [7, 0, 3.5, 4, 0, 0],
            fill: "#000",
            opacity: "0.6",
          }),
        ),
      )
    }
    return setNodeId(result, this)
  }
}

class BlockView {
  constructor(block, options) {
    Object.assign(this, block)
    this.children = block.children.map(child => newView(child, options))
    this.comment = this.comment ? newView(this.comment, options) : null

    // Store the original block for path reference
    this.block = block

    if (
      Object.prototype.hasOwnProperty.call(aliasExtensions, this.info.category)
    ) {
      // handle aliases first
      this.info.category = aliasExtensions[this.info.category]
    }
    if (
      Object.prototype.hasOwnProperty.call(movedExtensions, this.info.category)
    ) {
      this.info.category = movedExtensions[this.info.category]
    } else if (
      Object.prototype.hasOwnProperty.call(extensions, this.info.category)
    ) {
      this.info.category = "extension"
    }

    this.x = 0
    this.width = null
    this.height = null
    this.firstLine = null
    this.innerWidth = null
  }

  get isBlock() {
    return true
  }

  measure() {
    for (const child of this.children) {
      if (child.measure) {
        child.measure()
      }
    }
    if (this.comment) {
      this.comment.measure()
    }
  }

  static get shapes() {
    return {
      stack: SVG.stackRect,
      "c-block": SVG.stackRect,
      "if-block": SVG.stackRect,
      celse: SVG.stackRect,
      cend: SVG.stackRect,

      cap: SVG.capRect,
      reporter: SVG.roundedRect,
      boolean: SVG.pointedRect,
      hat: SVG.hatRect,
      cat: SVG.hatRect,
      "define-hat": SVG.procHatRect,
      "define-cat": SVG.procHatRect,
      ring: SVG.roundedRect,
    }
  }

  drawSelf(w, h, lines) {
    // mouths
    if (lines.length > 1) {
      return SVG.mouthRect(w, h, this.isFinal, lines, {
        class: `sb-${this.info.category} sb-bevel`,
      })
    }

    // outlines
    if (this.info.shape === "outline") {
      return SVG.setProps(SVG.stackRect(w, h), {
        class: "sb-outline",
      })
    }

    // rings
    if (this.isRing) {
      const child = this.children[0]
      // We use isStack for InputView; isBlock for BlockView; isScript for ScriptView.
      if (child && (child.isStack || child.isBlock || child.isScript)) {
        const shape = child.isScript
          ? "stack"
          : child.isStack
            ? child.shape
            : child.info.shape
        return SVG.ringRect(w, h, child.y, child.width, child.height, shape, {
          class: `sb-${this.info.category} sb-bevel`,
        })
      }
    }

    const func = BlockView.shapes[this.info.shape]
    if (!func) {
      throw new Error(`no shape func: ${this.info.shape}`)
    }
    return func(w, h, {
      class: `sb-${this.info.category} sb-bevel`,
    })
  }

  minDistance(child) {
    if (this.isBoolean) {
      return child.isReporter
        ? (4 + child.height / 4) | 0
        : child.isLabel
          ? (5 + child.height / 2) | 0
          : child.isBoolean || child.shape === "boolean"
            ? 5
            : (2 + child.height / 2) | 0
    }
    if (this.isReporter) {
      return (child.isInput && child.isRound) ||
        ((child.isReporter || child.isBoolean) && !child.hasScript)
        ? 0
        : child.isLabel
          ? (2 + child.height / 2) | 0
          : (-2 + child.height / 2) | 0
    }
    return 0
  }

  static get padding() {
    return {
      hat: [15, 6, 2],
      cat: [15, 6, 2],
      "define-hat": [21, 8, 9],
      "define-cat": [21, 8, 9],
      reporter: [3, 4, 1],
      boolean: [3, 4, 2],
      cap: [6, 6, 2],
      "c-block": [3, 6, 2],
      "if-block": [3, 6, 2],
      ring: [4, 4, 2],
      null: [4, 6, 2],
    }
  }

  draw() {
    const isDefine =
      this.info.shape === "define-hat" || this.info.shape === "define-cat"
    let children = this.children

    const padding = BlockView.padding[this.info.shape] || BlockView.padding.null
    let pt = padding[0]
    const px = padding[1]
    const pb = padding[2]

    let y = 0
    const Line = function (y) {
      this.y = y
      this.width = 0
      this.height = y ? 13 : 16
      this.children = []
    }

    let innerWidth = 0
    let scriptWidth = 0
    let line = new Line(y)
    const pushLine = isLast => {
      if (lines.length === 0) {
        line.height += pt + pb
      } else {
        line.height += isLast ? 0 : +2
        line.y -= 1
      }
      y += line.height
      lines.push(line)
    }

    if (this.info.isRTL) {
      let start = 0
      const flip = () => {
        children = children
          .slice(0, start)
          .concat(children.slice(start, i).reverse())
          .concat(children.slice(i))
      }
      let i
      for (i = 0; i < children.length; i++) {
        if (children[i].isScript) {
          flip()
          start = i + 1
        }
      }
      if (start < i) {
        flip()
      }
    }

    const lines = []
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      child.el = child.draw(this)

      if (child.isScript && this.isCommand) {
        this.hasScript = true
        pushLine()
        child.y = y
        lines.push(child)
        scriptWidth = Math.max(scriptWidth, Math.max(1, child.width))
        child.height = Math.max(12, child.height) + 3
        y += child.height
        line = new Line(y)
      } else if (child.isArrow) {
        line.children.push(child)
      } else {
        const cmw = i > 0 ? 30 : 0 // 27
        const md = this.isCommand ? 0 : this.minDistance(child)
        const mw = this.isCommand
          ? child.isBlock || child.isInput
            ? cmw
            : 0
          : md
        if (mw && !lines.length && line.width < mw - px) {
          line.width = mw - px
        }
        child.x = line.width
        line.width += child.width
        innerWidth = Math.max(innerWidth, line.width + Math.max(0, md - px))
        line.width += 4
        if (!child.isLabel) {
          line.height = Math.max(line.height, child.height)
        }
        line.children.push(child)
      }
    }
    pushLine(true)

    innerWidth = Math.max(
      innerWidth + px * 2,
      this.isHat || this.hasScript
        ? 83
        : this.isCommand || this.isOutline || this.isRing
          ? 39
          : 20,
    )
    this.height = y
    this.width = scriptWidth
      ? Math.max(innerWidth, 15 + scriptWidth)
      : innerWidth
    if (isDefine) {
      const p = Math.min(26, (3.5 + 0.13 * innerWidth) | 0) - 18
      this.height += p
      pt += 2 * p
    }
    this.firstLine = lines[0]
    this.innerWidth = innerWidth

    const objects = []

    for (const line of lines) {
      if (line.isScript) {
        objects.push(SVG.move(15, line.y, line.el))
        continue
      }

      const h = line.height

      for (const child of line.children) {
        if (child.isArrow) {
          objects.push(SVG.move(innerWidth - 15, this.height - 3, child.el))
          continue
        }

        let y = pt + (h - child.height - pt - pb) / 2 - 1
        if (isDefine && child.isLabel) {
          y += 3
        } else if (child.isIcon) {
          y += child.dy | 0
        }
        if (this.isRing) {
          child.y = (line.y + y) | 0
          if (child.isInset) {
            continue
          }
        }
        objects.push(SVG.move(px + child.x, (line.y + y) | 0, child.el))

        if (child.diff === "+") {
          const ellipse = SVG.insEllipse(child.width, child.height)
          objects.push(SVG.move(px + child.x, (line.y + y) | 0, ellipse))
        }
      }
    }

    const el = this.drawSelf(innerWidth, this.height, lines)
    objects.splice(0, 0, el)
    if (this.info.color) {
      SVG.setProps(el, {
        fill: this.info.color,
      })
    }

    const group = SVG.group(objects)

    // Add data-block-path attribute for highlighting support
    if (this.block && this.block.blockPath) {
      SVG.setProps(group, {
        "data-block-path": this.block.blockPath,
      })
    }

    return setNodeId(hideElement(group, this.hidden), this)
  }
}

class CommentView {
  constructor(comment, options) {
    Object.assign(this, comment)
    this.label = newView(comment.label, options)

    this.width = null
  }

  get isComment() {
    return true
  }

  static get lineLength() {
    return 12
  }

  get height() {
    return 20
  }

  measure() {
    this.label.measure()
  }

  draw() {
    const labelEl = this.label.draw()

    this.width = this.label.width + 16
    return setNodeId(
      SVG.group([
        SVG.commentLine(this.hasBlock ? CommentView.lineLength : 0, 6),
        SVG.commentRect(this.width, this.height, {
          class: "sb-comment",
        }),
        SVG.move(8, 4, labelEl),
      ]),
      this,
    )
  }
}

class GlowView {
  constructor(glow, options) {
    Object.assign(this, glow)
    this.child = newView(glow.child, options)

    this.width = null
    this.height = null
    this.y = 0
  }

  get isGlow() {
    return true
  }

  measure() {
    this.child.measure()
  }

  drawSelf() {
    const c = this.child
    let el
    const w = this.width
    const h = this.height - 1
    if (c.isScript) {
      if (!c.isEmpty && c.blocks[0].isHat) {
        el = SVG.hatRect(w, h)
      } else if (c.isFinal) {
        el = SVG.capRect(w, h)
      } else {
        el = SVG.stackRect(w, h)
      }
    } else {
      el = c.drawSelf(w, h, [])
    }
    return SVG.setProps(el, {
      class: "sb-diff sb-diff-ins",
    })
  }
  // TODO how can we always raise Glows above their parents?

  draw() {
    const c = this.child
    const el = c.isScript ? c.draw(true) : c.draw()

    this.width = c.width
    this.height = (c.isBlock && c.firstLine.height) || c.height

    // encircle
    return hideElement(SVG.group([el, this.drawSelf()]), isNodeHidden(c))
  }
}

class ScriptView {
  constructor(script, options) {
    Object.assign(this, script)
    this.blocks = script.blocks.map(block => newView(block, options))

    this.y = 0
  }

  get isScript() {
    return true
  }

  measure() {
    for (const block of this.blocks) {
      block.measure()
    }
  }

  draw(inside) {
    const children = []
    let y = 0
    this.width = 0
    for (const block of this.blocks) {
      const x = inside ? 0 : 2
      const child = block.draw()
      children.push(SVG.move(x, y, child))
      this.width = Math.max(this.width, block.width)

      const diff = block.diff || block.info?.diff
      if (diff === "-") {
        const dw = block.width
        const dh = block.firstLine.height || block.height
        const line = hideElement(SVG.strikethroughLine(dw), isNodeHidden(block))
        children.push(SVG.move(x, y + dh / 2 + 1, line))
        this.width = Math.max(this.width, block.width)
      }

      y += block.height

      const comment = block.comment
      if (comment) {
        const line = block.firstLine
        const cx = block.innerWidth + 2 + CommentView.lineLength
        const cy = y - block.height + line.height / 2
        const el = hideElement(comment.draw(), isNodeHidden(block))
        children.push(SVG.move(cx, cy - comment.height / 2, el))
        this.width = Math.max(this.width, cx + comment.width)
      }
    }
    this.height = y
    if (!inside && !this.isFinal) {
      this.height += 3
    }
    const lastBlock = this.blocks[this.blocks.length - 1]
    if (!inside && lastBlock.isGlow) {
      this.height += 2 // TODO unbreak this
    }
    return setNodeId(SVG.group(children), this)
  }
}

class DocumentView {
  constructor(doc, options) {
    Object.assign(this, doc)
    this.scripts = doc.scripts.map(script => newView(script, options))

    // Store reference to original document for block lookup
    this.doc = doc

    this.width = null
    this.height = null
    this.el = null
    this.defs = null
    this.scale = options.scale

    // Map of blockPath -> { el } for highlighting
    this.elementMap = new Map()
    // Map of external node ID -> first rendered element in document order
    this._idElementMap = new Map()
  }

  measure() {
    this.scripts.forEach(script => script.measure())
  }

  render(cb) {
    if (typeof cb === "function") {
      throw new Error("render() no longer takes a callback")
    }

    // measure strings
    this.measure()

    // TODO: separate layout + render steps.
    // render each script
    let width = 0
    let height = 0
    const elements = []
    for (const script of this.scripts) {
      if (height) {
        height += 10
      }
      script.y = height
      elements.push(SVG.move(0, height, script.draw()))
      height += script.height
      width = Math.max(width, script.width + 4)
    }
    this.width = width
    this.height = height

    // return SVG
    const svg = SVG.newSVG(width, height, this.scale)
    svg.appendChild(
      (this.defs = SVG.withChildren(SVG.el("defs"), [
        bevelFilter("bevelFilter", false),
        bevelFilter("inputBevelFilter", true),
        darkFilter("inputDarkFilter"),
        ...makeIcons(),
      ])),
    )

    svg.appendChild(SVG.group(elements))
    this.el = svg

    // Build element map after rendering
    this._buildElementMap()

    return svg
  }

  /** Build the rendered element indexes. */
  _buildElementMap() {
    if (!this.el) {
      return
    }

    this.elementMap.clear()
    const blocks = elementsWithAttribute(this.el, "data-block-path")
    blocks.forEach(el => {
      const path = el.getAttribute("data-block-path")
      if (path) {
        this.elementMap.set(path, { el })
      }
    })

    this._idElementMap.clear()
    const identifiedNodes = elementsWithAttribute(this.el, "data-sb-id")
    identifiedNodes.forEach(el => {
      const id = el.getAttribute("data-sb-id")
      if (id != null && !this._idElementMap.has(id)) {
        this._idElementMap.set(id, { el })
      }
    })
  }

  /**
   * Get the SVG element for a block by its path
   * @param {string} path - Block path (e.g., "1.2.1")
   * @returns {SVGElement|null}
   */
  getElementByPath(path) {
    const entry = this.elementMap.get(path)
    return entry ? entry.el : null
  }

  /**
   * Get the first rendered element with an external node ID.
   * @param {string} id - External node ID
   * @returns {SVGElement|null}
   */
  getElementById(id) {
    const entry = this._idElementMap.get(id)
    return entry ? entry.el : null
  }

  /**
   * Highlight a block by its path
   * @param {string} path - Block path
   * @param {Object} options - { blink: boolean }
   */
  highlightBlock(path, options = {}) {
    const el = this.getElementByPath(path)
    if (!el) {
      return false
    }

    // Add highlight class to the first child (the shape element)
    const shapeEl = el.firstElementChild
    if (shapeEl) {
      // Clear any existing highlight classes first
      shapeEl.classList.remove("sb-highlight", "sb-blink")
      // Force browser reflow to reset animation
      void shapeEl.getBBox()

      // Now add the new highlight classes
      shapeEl.classList.add("sb-highlight")
      if (options.blink) {
        shapeEl.classList.add("sb-blink")
      }
    }
    return true
  }

  /**
   * Clear highlight from a block
   * @param {string} path - Block path, or null to clear all
   */
  clearHighlight(path = null) {
    if (path) {
      const el = this.getElementByPath(path)
      if (el) {
        const shapeEl = el.firstElementChild
        if (shapeEl) {
          shapeEl.classList.remove("sb-highlight", "sb-blink")
        }
      }
    } else {
      // Clear all highlights
      const highlighted = this.el.querySelectorAll(".sb-highlight")
      highlighted.forEach(el => {
        el.classList.remove("sb-highlight", "sb-blink")
      })
    }
  }

  /* Export SVG image as XML string */
  exportSVGString() {
    if (this.el == null) {
      throw new Error("call draw() first")
    }

    const style = makeStyle()
    this.defs.appendChild(style)
    const xml = new SVG.XMLSerializer().serializeToString(this.el)
    this.defs.removeChild(style)
    return xml
  }

  /* Export SVG image as data URI */
  exportSVG() {
    const xml = this.exportSVGString()
    return `data:image/svg+xml;utf8,${xml.replace(/[#]/g, encodeURIComponent)}`
  }

  toCanvas(cb, exportScale) {
    exportScale = exportScale || 1.0

    const canvas = SVG.makeCanvas()
    canvas.width = Math.max(1, this.width * exportScale * this.scale)
    canvas.height = Math.max(1, this.height * exportScale * this.scale)
    const context = canvas.getContext("2d")

    const image = new Image()
    image.src = this.exportSVG()
    image.onload = () => {
      context.save()
      context.scale(exportScale, exportScale)
      context.drawImage(image, 0, 0)
      context.restore()

      cb(canvas)
    }
  }

  exportPNG(cb, scale) {
    this.toCanvas(canvas => {
      if (URL && URL.createObjectURL && Blob && canvas.toBlob) {
        canvas.toBlob(blob => {
          cb(URL.createObjectURL(blob))
        }, "image/png")
      } else {
        cb(canvas.toDataURL("image/png"))
      }
    }, scale)
  }
}

const viewFor = node => {
  switch (node.constructor) {
    case Label:
      return LabelView
    case Icon:
      return IconView
    case Input:
      return InputView
    case Block:
      return BlockView
    case Comment:
      return CommentView
    case Glow:
      return GlowView
    case Script:
      return ScriptView
    case Document:
      return DocumentView
    default:
      throw new Error(`no view for ${node.constructor.name}`)
  }
}

export const newView = (node, options) => new (viewFor(node))(node, options)
