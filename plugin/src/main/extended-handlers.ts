/** Local Figma Plugin API commands. MCP input is validated by extended-schema.ts. */

interface ColorChannels extends RGB {
  a?: number;
}
type ColorInput = string | ColorChannels;
type VariableInput = string | number | boolean | ColorChannels;
type BindField = VariableBindableNodeField | VariableBindableTextField | "fills" | "strokes";
type PropertyType = Exclude<ComponentPropertyType, "SLOT">;
type AssetFormat = "PNG" | "JPG" | "SVG" | "PDF" | "MP4" | "GIF" | "WEBM";
interface Position {
  parentId?: string;
  name?: string;
  x?: number;
  y?: number;
}
interface TypeStyle {
  fontFamily?: string;
  fontStyle?: string;
  fontSize?: number;
  textDecoration?: TextDecoration;
  textCase?: TextCase;
  letterSpacing?: LetterSpacing | number;
  lineHeight?: LineHeight | number;
}
interface StyleText extends TypeStyle {
  fontName?: FontName;
  paragraphIndent?: number;
  paragraphSpacing?: number;
  listSpacing?: number;
  leadingTrim?: LeadingTrim;
  textWrapStyle?: TextWrapStyle;
  hangingPunctuation?: boolean;
  hangingList?: boolean;
}
interface PaintCommon {
  visible?: boolean;
  opacity?: number;
  blendMode?: BlendMode;
}
type PaintInput = PaintCommon &
  (
    | { type: "SOLID"; color: ColorInput }
    | {
        type: GradientPaint["type"];
        gradientStops: { position: number; color: ColorInput; opacity?: number }[];
        gradientTransform?: Transform;
      }
    | {
        type: "IMAGE";
        imageHash: string;
        scaleMode?: ImagePaint["scaleMode"];
        imageTransform?: Transform;
        scalingFactor?: number;
        rotation?: number;
      }
  );
type EffectInput =
  | (Omit<DropShadowEffect, "color" | "visible" | "blendMode"> & {
      color: ColorInput;
      opacity?: number;
      visible?: boolean;
      blendMode?: BlendMode;
    })
  | (Omit<InnerShadowEffect, "color" | "visible" | "blendMode"> & {
      color: ColorInput;
      opacity?: number;
      visible?: boolean;
      blendMode?: BlendMode;
    })
  | (Omit<BlurEffectNormal, "visible" | "blurType"> & { visible?: boolean; blurType?: "NORMAL" })
  | (Omit<BlurEffectProgressive, "visible"> & { visible?: boolean });
type GridInput =
  | (Omit<GridLayoutGrid, "color"> & { color?: ColorInput })
  | (Omit<RowsColsLayoutGrid, "color" | "count"> & { color?: ColorInput; count: number | "AUTO" });
interface StyleData {
  name?: string;
  description?: string;
  paints?: PaintInput[];
  text?: StyleText;
  effects?: EffectInput[];
  layoutGrids?: GridInput[];
}
type LinkedStyle = "fill" | "stroke" | "text" | "effect" | "grid";
interface RangeStyle extends TypeStyle {
  nodeId: string;
  start?: number;
  end?: number;
  matchText?: string;
  occurrence?: number;
  fillColor?: ColorInput;
  hyperlinkUrl?: string;
}
interface CommandParams {
  create_variable_collection: { name: string; modes?: string[] };
  create_variable: {
    collectionId: string;
    name: string;
    resolvedType: VariableResolvedDataType;
    value?: VariableInput;
    modeId?: string;
    description?: string;
  };
  set_variable_value: {
    variableId: string;
    modeId?: string;
    modeName?: string;
    value?: VariableInput;
    aliasVariableId?: string;
  };
  bind_variable: {
    nodeId: string;
    field: BindField;
    variableId: string | null;
    paintIndex?: number;
  };
  delete_variable: { variableId: string; confirm: true };
  delete_variable_collection: { collectionId: string; confirm: true };
  get_selection_variables: { nodeId?: string; maxDepth?: number };
  create_instance: Position & { componentId?: string; componentKey?: string };
  swap_instance: { instanceId: string; newComponentId?: string; newComponentKey?: string };
  set_instance_properties: { instanceId: string; properties: Record<string, string | boolean> };
  detach_instance: { instanceId: string };
  manage_component_properties: {
    componentId: string;
    action: "add" | "edit" | "delete";
    propertyName: string;
    propertyType?: PropertyType;
    defaultValue?: string | boolean;
  };
  create_style: StyleData & { styleType: "paint" | "text" | "effect" | "grid"; name: string };
  update_style: StyleData & { styleId: string };
  apply_style: { nodeId: string; styleType: LinkedStyle; styleId: string };
  delete_style: { styleId: string; confirm: true };
  boolean_operation: {
    operation: "UNION" | "SUBTRACT" | "INTERSECT" | "EXCLUDE";
    nodeIds: string[];
    name?: string;
  };
  flatten_nodes: { nodeIds: string[]; name?: string };
  set_mask: { nodeId: string; isMask: boolean; maskType?: MaskType };
  set_vector_paths: Position & {
    nodeId?: string;
    paths: { data: string; windingRule?: WindingRule }[];
    fillColor?: ColorInput;
    strokeColor?: ColorInput;
    strokeWeight?: number;
  };
  update_image_fill: {
    nodeId: string;
    imageBase64: string;
    scaleMode?: ImagePaint["scaleMode"];
    paintIndex?: number;
    opacity?: number;
  };
  set_node_lock: { nodeIds: string[]; locked: boolean };
  reorder_node: {
    nodeId: string;
    position?: "front" | "back" | "forward" | "backward";
    index?: number;
  };
  set_text_range_style: RangeStyle;
  get_node_css: { nodeId: string };
  get_annotations: { nodeId: string };
  set_annotations: { nodeId: string; annotations: Annotation[] };
  get_dev_resources: { nodeId: string };
  set_dev_resources: {
    nodeId: string;
    action: "add" | "edit" | "delete";
    url: string;
    name?: string;
  };
  export_node_assets: {
    nodeId: string;
    format?: AssetFormat;
    scale?: number;
    includeImageFills?: boolean;
  };
  save_version: { title: string; description?: string };
}
type CommandName = keyof CommandParams;
type CommandHandlers = { [K in CommandName]: (params: CommandParams[K]) => Promise<unknown> };
const READ_COMMANDS = new Set<CommandName>([
  "get_selection_variables",
  "get_node_css",
  "get_annotations",
  "get_dev_resources",
  "export_node_assets",
]);
const DESIGN_ONLY_COMMANDS = new Set<CommandName>([
  "create_variable_collection",
  "create_variable",
  "set_variable_value",
  "bind_variable",
  "delete_variable",
  "delete_variable_collection",
  "get_selection_variables",
  "create_instance",
  "swap_instance",
  "set_instance_properties",
  "detach_instance",
  "manage_component_properties",
  "create_style",
  "update_style",
  "apply_style",
  "delete_style",
  "boolean_operation",
  "flatten_nodes",
  "set_mask",
  "set_vector_paths",
  "get_annotations",
  "set_annotations",
]);

async function scene(id: string): Promise<SceneNode> {
  const node = id ? await figma.getNodeByIdAsync(id) : null;
  if (!node || node.type === "PAGE" || node.type === "DOCUMENT")
    throw new Error(`Scene node not found: ${id}`);
  return node;
}

function requireCapability<
  K extends keyof (SceneNode & GeometryMixin & BlendMixin & BaseFrameMixin & AnnotationsMixin),
>(
  node: SceneNode,
  key: K
): asserts node is SceneNode &
  Pick<SceneNode & GeometryMixin & BlendMixin & BaseFrameMixin & AnnotationsMixin, K> {
  if (!(key in node)) throw new Error(`${node.type} node ${node.id} does not support ${key}.`);
}

async function container(id?: string): Promise<BaseNode & ChildrenMixin> {
  const node = id === undefined ? figma.currentPage : await figma.getNodeByIdAsync(id);
  if (!node || node.type === "DOCUMENT" || !("appendChild" in node))
    throw new Error(`Container not found or cannot contain layers: ${id}`);
  if (node.type === "PAGE") await node.loadAsync();
  return node;
}

function rgba(input: ColorInput): RGBA {
  if (typeof input === "string") {
    if (!/^#(?:[\da-f]{6}|[\da-f]{8})$/i.test(input)) throw new Error("Use #RRGGBB or #RRGGBBAA.");
    const channel = (position: number) => parseInt(input.slice(position, position + 2), 16) / 255;
    return { r: channel(1), g: channel(3), b: channel(5), a: input.length === 9 ? channel(7) : 1 };
  }
  const { r, g, b, a = 1 } = input;
  if (![r, g, b, a].every((channel) => Number.isFinite(channel) && channel >= 0 && channel <= 1)) {
    throw new Error("RGB(A) channels must be numbers from 0 to 1.");
  }
  return { r, g, b, a };
}

function solid(input: ColorInput, overrides: PaintCommon = {}): SolidPaint {
  const { r, g, b, a } = rgba(input);
  return { type: "SOLID", color: { r, g, b }, ...overrides, opacity: a * (overrides.opacity ?? 1) };
}

async function loadFonts(fonts: readonly FontName[]): Promise<void> {
  const unique = new Map(fonts.map((font) => [JSON.stringify(font), font]));
  await Promise.all(
    [...unique.values()].map(async (font) => {
      try {
        await figma.loadFontAsync(font);
      } catch (error) {
        throw new Error(`Could not load font ${font.family} ${font.style}: ${String(error)}`);
      }
    })
  );
}

function textFonts(node: TextNode): FontName[] {
  if (node.characters.length) return node.getRangeAllFontNames(0, node.characters.length);
  return node.fontName === figma.mixed ? [] : [node.fontName];
}

async function variable(id: string): Promise<Variable> {
  const item = id ? await figma.variables.getVariableByIdAsync(id) : null;
  if (!item) throw new Error(`Variable not found: ${id}`);
  return item;
}

async function collection(id: string): Promise<VariableCollection> {
  const item = id ? await figma.variables.getVariableCollectionByIdAsync(id) : null;
  if (!item) throw new Error(`Variable collection not found: ${id}`);
  return item;
}

function local(item: { remote: boolean; name: string }): void {
  if (item.remote)
    throw new Error(`Cannot edit published library item "${item.name}"; open its source file.`);
}

function modeOf(item: VariableCollection, id?: string, name?: string) {
  const mode = item.modes.find((entry) =>
    name !== undefined ? entry.name === name : entry.modeId === (id ?? item.defaultModeId)
  );
  if (!mode)
    throw new Error(
      `Mode ${name ?? id ?? item.defaultModeId} is not in collection "${item.name}".`
    );
  return mode;
}

function variableValue(type: VariableResolvedDataType, value: VariableInput): VariableValue {
  if (
    type === "COLOR" &&
    (typeof value === "string" || (typeof value === "object" && value !== null))
  )
    return rgba(value);
  if (type === "FLOAT" && typeof value === "number" && Number.isFinite(value)) return value;
  if (type === "STRING" && typeof value === "string") return value;
  if (type === "BOOLEAN" && typeof value === "boolean") return value;
  throw new Error(`Value must match ${type}.`);
}

function variableInfo(item: Variable) {
  return {
    variableId: item.id,
    key: item.key,
    name: item.name,
    description: item.description,
    remote: item.remote,
    collectionId: item.variableCollectionId,
    resolvedType: item.resolvedType,
    valuesByMode: item.valuesByMode,
  };
}

function confirmDelete(confirm: boolean): void {
  if (confirm !== true) throw new Error("This operation requires confirm: true.");
}

function aliases(value: unknown, field: string, bindings: Map<string, Set<string>>): void {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) aliases(item, `${field}[${index}]`, bindings);
  } else if (value && typeof value === "object") {
    if (
      "type" in value &&
      value.type === "VARIABLE_ALIAS" &&
      "id" in value &&
      typeof value.id === "string"
    ) {
      const fields = bindings.get(value.id) ?? new Set<string>();
      fields.add(field);
      bindings.set(value.id, fields);
    } else {
      for (const [name, item] of Object.entries(value))
        aliases(item, field ? `${field}.${name}` : name, bindings);
    }
  }
}

function styleInfo(style: BaseStyle) {
  const base = {
    styleId: style.id,
    key: style.key,
    name: style.name,
    description: style.description,
    type: style.type,
    remote: style.remote,
  };
  switch (style.type) {
    case "PAINT":
      return { ...base, paints: style.paints };
    case "TEXT":
      return {
        ...base,
        text: {
          fontName: style.fontName,
          fontSize: style.fontSize,
          textCase: style.textCase,
          textDecoration: style.textDecoration,
          lineHeight: style.lineHeight,
          letterSpacing: style.letterSpacing,
          paragraphIndent: style.paragraphIndent,
          paragraphSpacing: style.paragraphSpacing,
          listSpacing: style.listSpacing,
          leadingTrim: style.leadingTrim,
          textWrapStyle: style.textWrapStyle,
          hangingPunctuation: style.hangingPunctuation,
          hangingList: style.hangingList,
        },
      };
    case "EFFECT":
      return { ...base, effects: style.effects };
    case "GRID":
      return {
        ...base,
        layoutGrids: style.layoutGrids.map((grid) =>
          grid.pattern !== "GRID" && grid.count === Infinity ? { ...grid, count: "AUTO" } : grid
        ),
      };
    default:
      return base;
  }
}

/** Inspect only the supplied roots and their descendants; resolve each alias in the consuming node. */
async function selectionVariables({
  nodeId,
  maxDepth = Number.POSITIVE_INFINITY,
}: CommandParams["get_selection_variables"]) {
  const roots = nodeId ? [await scene(nodeId)] : figma.currentPage.selection;
  const variables = new Map<string, Promise<Variable | null>>();
  const styles = new Map<string, Promise<BaseStyle | null>>();
  const variableBindings = [];
  const styleBindings = [];
  const stack = Array.from(roots, (node) => ({ node, depth: 0 })).reverse();
  let visited = 0;
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    visited++;
    const refs = new Map<string, Set<string>>();
    const linked = new Map<string, Set<string>>();
    const addStyle = (id: unknown, field: string) => {
      if (typeof id !== "string" || !id) return;
      const fields = linked.get(id) ?? new Set<string>();
      fields.add(field);
      linked.set(id, fields);
    };
    aliases(node.boundVariables, "", refs);
    for (const field of ["fills", "strokes", "effects", "layoutGrids"] as const) {
      if (field in node)
        aliases(
          (node as SceneNode & Partial<GeometryMixin & BlendMixin & BaseFrameMixin>)[field],
          field,
          refs
        );
    }
    for (const field of [
      "fillStyleId",
      "strokeStyleId",
      "textStyleId",
      "effectStyleId",
      "gridStyleId",
      "animationStyleId",
    ] as const) {
      if (field in node)
        addStyle((node as SceneNode & Partial<Record<typeof field, unknown>>)[field], field);
    }
    if (node.type === "TEXT" && node.characters.length) {
      for (const range of node.getStyledTextSegments([
        "textStyleId",
        "fillStyleId",
        "fills",
        "boundVariables",
      ])) {
        const where = `text[${range.start}:${range.end}]`;
        addStyle(range.textStyleId, `${where}.textStyleId`);
        addStyle(range.fillStyleId, `${where}.fillStyleId`);
        aliases(range.boundVariables, where, refs);
        aliases(range.fills, `${where}.fills`, refs);
      }
    }
    for (const [id, fields] of linked) {
      let pending = styles.get(id);
      if (!pending) styles.set(id, (pending = figma.getStyleByIdAsync(id)));
      const style = await pending;
      styleBindings.push({
        nodeId: node.id,
        styleId: id,
        fields: [...fields],
        ...(style ? {} : { unavailable: true }),
      });
    }
    for (const [id, fields] of refs) {
      let pending = variables.get(id);
      if (!pending) variables.set(id, (pending = figma.variables.getVariableByIdAsync(id)));
      const item = await pending;
      const base = { nodeId: node.id, variableId: id, fields: [...fields] };
      if (!item) {
        variableBindings.push({ ...base, unavailable: true });
        continue;
      }
      try {
        const resolved = item.resolveForConsumer(node);
        variableBindings.push({
          ...base,
          ...resolved,
          modeId: node.resolvedVariableModes[item.variableCollectionId],
        });
      } catch (error) {
        variableBindings.push({
          ...base,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (depth < maxDepth && "children" in node) {
      const children = node.children;
      for (let index = children.length - 1; index >= 0; index--)
        stack.push({ node: children[index], depth: depth + 1 });
    }
  }
  const foundVariables = (await Promise.all(variables.values())).filter(
    (item): item is Variable => item !== null
  );
  const foundStyles = (await Promise.all(styles.values())).filter(
    (item): item is BaseStyle => item !== null
  );
  return {
    rootNodeIds: roots.map((node) => node.id),
    visited,
    variables: foundVariables.map(variableInfo),
    styles: foundStyles.map(styleInfo),
    variableBindings,
    styleBindings,
  };
}

async function component(id?: string, key?: string): Promise<ComponentNode> {
  if ((id === undefined) === (key === undefined))
    throw new Error("Provide exactly one component ID or library key.");
  if (key !== undefined) return figma.importComponentByKeyAsync(key);
  const node = await scene(id!);
  if (node.type !== "COMPONENT")
    throw new Error(`${id} is not a component; choose a COMPONENT, not a COMPONENT_SET.`);
  return node;
}

async function instance(id: string): Promise<InstanceNode> {
  const node = await scene(id);
  if (node.type !== "INSTANCE") throw new Error(`${id} is not an instance.`);
  return node;
}

function nodeInfo(node: SceneNode) {
  return {
    nodeId: node.id,
    name: node.name,
    type: node.type,
    parentId: node.parent?.id,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
  };
}

function place(node: SceneNode, params: Position, parent?: ChildrenMixin): void {
  if (parent) parent.appendChild(node);
  if (params.name !== undefined) node.name = params.name;
  if (params.x !== undefined) node.x = params.x;
  if (params.y !== undefined) node.y = params.y;
}

async function componentProperties(params: CommandParams["manage_component_properties"]) {
  const { componentId, action, propertyName, propertyType, defaultValue } = params;
  const node = await scene(componentId);
  if (node.type !== "COMPONENT" && node.type !== "COMPONENT_SET") {
    throw new Error(`${componentId} is not a component or component set.`);
  }
  local(node);
  let key = propertyName;
  switch (action) {
    case "add":
      if (!propertyType || defaultValue === undefined)
        throw new Error("Adding requires propertyType and defaultValue.");
      if ((propertyType === "BOOLEAN") !== (typeof defaultValue === "boolean")) {
        throw new Error(
          `${propertyType} requires ${propertyType === "BOOLEAN" ? "a boolean" : "a string"} defaultValue.`
        );
      }
      key = node.addComponentProperty(propertyName, propertyType, defaultValue);
      break;
    case "edit":
    case "delete": {
      const definition = node.componentPropertyDefinitions[propertyName];
      if (!definition)
        throw new Error(
          `Property ${propertyName} was not found; use its exact Figma key (including # suffix).`
        );
      if (definition.type === "VARIANT") {
        throw new Error(
          "Figma Plugin API cannot edit a VARIANT default or delete a VARIANT property; manage variants in Figma."
        );
      }
      if (action === "delete") {
        node.deleteComponentProperty(propertyName);
        break;
      }
      if (definition.type === "SLOT")
        throw new Error("Figma Plugin API does not accept a default value for SLOT properties.");
      if (
        defaultValue === undefined ||
        (definition.type === "BOOLEAN") !== (typeof defaultValue === "boolean")
      ) {
        throw new Error(
          `Use a ${definition.type === "BOOLEAN" ? "boolean" : "string"} defaultValue for ${definition.type}.`
        );
      }
      key = node.editComponentProperty(propertyName, { defaultValue });
      break;
    }
    default:
      throw new Error(`Unsupported component property action: ${action}`);
  }
  return {
    componentId: node.id,
    action,
    propertyName: key,
    definitions: node.componentPropertyDefinitions,
  };
}

function toPaint(input: PaintInput): Paint {
  if (input.type === "SOLID") {
    const { type: _type, color, ...options } = input;
    return solid(color, options);
  }
  if (input.type === "IMAGE") {
    if (!figma.getImageByHash(input.imageHash))
      throw new Error(`Image hash not found: ${input.imageHash}`);
    const scaleMode = input.scaleMode ?? "FILL";
    return {
      ...input,
      scaleMode,
      ...(scaleMode === "CROP" && !input.imageTransform
        ? {
            imageTransform: [
              [1, 0, 0],
              [0, 1, 0],
            ] as Transform,
          }
        : {}),
      ...(scaleMode === "TILE" && input.scalingFactor === undefined ? { scalingFactor: 1 } : {}),
    };
  }
  return {
    ...input,
    gradientTransform: input.gradientTransform ?? [
      [1, 0, 0],
      [0, 1, 0],
    ],
    gradientStops: input.gradientStops.map((stop) => {
      const color = rgba(stop.color);
      return { position: stop.position, color: { ...color, a: color.a * (stop.opacity ?? 1) } };
    }),
  };
}

function toEffect(input: EffectInput): Effect {
  if ("color" in input) {
    const { opacity, ...shadow } = input;
    const color = rgba(input.color);
    return {
      ...shadow,
      color: { ...color, a: color.a * (opacity ?? 1) },
      visible: input.visible ?? true,
      blendMode: input.blendMode ?? "NORMAL",
    };
  }
  if (input.blurType === "PROGRESSIVE") return { ...input, visible: input.visible ?? true };
  return { ...input, blurType: "NORMAL", visible: input.visible ?? true };
}

function toGrid(input: GridInput): LayoutGrid {
  const { color, ...grid } = input;
  const converted = color === undefined ? {} : { color: rgba(color) };
  return grid.pattern === "GRID"
    ? { ...grid, ...converted }
    : { ...grid, ...converted, count: grid.count === "AUTO" ? Infinity : grid.count };
}

const toLetterSpacing = (value: LetterSpacing | number): LetterSpacing =>
  typeof value === "number" ? { unit: "PIXELS", value } : value;
const toLineHeight = (value: LineHeight | number): LineHeight =>
  typeof value === "number" ? { unit: "PIXELS", value } : value;

async function updateStyle(style: BaseStyle, params: StyleData) {
  const { paints, text, effects, layoutGrids } = params;
  if (
    (paints !== undefined && style.type !== "PAINT") ||
    (text !== undefined && style.type !== "TEXT") ||
    (effects !== undefined && style.type !== "EFFECT") ||
    (layoutGrids !== undefined && style.type !== "GRID")
  ) {
    throw new Error(`Style data must match the ${style.type} style.`);
  }
  if (style.type === "PAINT" && paints !== undefined) style.paints = paints.map(toPaint);
  if (style.type === "EFFECT" && effects !== undefined) style.effects = effects.map(toEffect);
  if (style.type === "GRID" && layoutGrids !== undefined)
    style.layoutGrids = layoutGrids.map(toGrid);
  if (style.type === "TEXT" && text) {
    const baseFont = text.fontName ?? style.fontName;
    const family = text.fontFamily ?? baseFont.family;
    const fontStyle = text.fontStyle ?? baseFont.style;
    const target =
      family === baseFont.family && fontStyle === baseFont.style
        ? baseFont
        : { family, style: fontStyle };
    await loadFonts([target]);
    if (text.fontName || text.fontFamily || text.fontStyle) style.fontName = target;
    if (text.fontSize !== undefined) style.fontSize = text.fontSize;
    if (text.textCase !== undefined) style.textCase = text.textCase;
    if (text.textDecoration !== undefined) style.textDecoration = text.textDecoration;
    if (text.letterSpacing !== undefined) style.letterSpacing = toLetterSpacing(text.letterSpacing);
    if (text.lineHeight !== undefined) style.lineHeight = toLineHeight(text.lineHeight);
    if (text.paragraphIndent !== undefined) style.paragraphIndent = text.paragraphIndent;
    if (text.paragraphSpacing !== undefined) style.paragraphSpacing = text.paragraphSpacing;
    if (text.listSpacing !== undefined) style.listSpacing = text.listSpacing;
    if (text.leadingTrim !== undefined) style.leadingTrim = text.leadingTrim;
    if (text.textWrapStyle !== undefined) style.textWrapStyle = text.textWrapStyle;
    if (text.hangingPunctuation !== undefined) style.hangingPunctuation = text.hangingPunctuation;
    if (text.hangingList !== undefined) style.hangingList = text.hangingList;
  }
  if (params.name !== undefined) style.name = params.name;
  if (params.description !== undefined) style.description = params.description;
  return styleInfo(style);
}

const styleCreators = {
  paint: () => figma.createPaintStyle(),
  text: () => figma.createTextStyle(),
  effect: () => figma.createEffectStyle(),
  grid: () => figma.createGridStyle(),
};
const linkedStyleTypes: Record<LinkedStyle, StyleType> = {
  fill: "PAINT",
  stroke: "PAINT",
  text: "TEXT",
  effect: "EFFECT",
  grid: "GRID",
};

async function findStyle(id: string) {
  const style = id ? await figma.getStyleByIdAsync(id) : null;
  if (!style) throw new Error(`Style not found: ${id}`);
  return style;
}

async function applyStyle({ nodeId, styleType, styleId }: CommandParams["apply_style"]) {
  const node = await scene(nodeId);
  const style = styleId === "" ? null : await findStyle(styleId);
  if (style && style.type !== linkedStyleTypes[styleType])
    throw new Error(`${styleType} requires a ${linkedStyleTypes[styleType]} style.`);
  switch (styleType) {
    case "fill":
      requireCapability(node, "setFillStyleIdAsync");
      if (node.type === "TEXT") await loadFonts(textFonts(node));
      await node.setFillStyleIdAsync(styleId);
      break;
    case "stroke":
      requireCapability(node, "setStrokeStyleIdAsync");
      await node.setStrokeStyleIdAsync(styleId);
      break;
    case "text":
      if (node.type !== "TEXT") throw new Error(`${node.type} does not support text styles.`);
      await loadFonts([...textFonts(node), ...(style?.type === "TEXT" ? [style.fontName] : [])]);
      await node.setTextStyleIdAsync(styleId);
      break;
    case "effect":
      requireCapability(node, "setEffectStyleIdAsync");
      await node.setEffectStyleIdAsync(styleId);
      break;
    case "grid":
      requireCapability(node, "setGridStyleIdAsync");
      await node.setGridStyleIdAsync(styleId);
      break;
    default:
      throw new Error(`Unsupported linked style type: ${styleType}`);
  }
  return { nodeId, styleType, styleId };
}

async function siblings(nodeIds: string[], minimum: number) {
  if (nodeIds.length < minimum || new Set(nodeIds).size !== nodeIds.length) {
    throw new Error(`Provide at least ${minimum} distinct node IDs.`);
  }
  const nodes = await Promise.all(nodeIds.map(scene));
  const parentId = nodes[0].parent?.id;
  if (!parentId || nodes.some((node) => node.parent?.id !== parentId)) {
    throw new Error("Nodes must be siblings; move them to a common parent first.");
  }
  return { nodes, parent: await container(parentId) };
}

function rangeOf(characters: string, params: RangeStyle): [number, number] {
  let { start, end } = params;
  if (params.matchText !== undefined) {
    const occurrence = params.occurrence ?? 1;
    if (
      start !== undefined ||
      end !== undefined ||
      !params.matchText ||
      !Number.isInteger(occurrence) ||
      occurrence < 1
    ) {
      throw new Error(
        "Provide nonempty matchText plus an optional positive occurrence, or start/end."
      );
    }
    let offset = 0;
    for (let index = 0; index < occurrence; index++) {
      start = characters.indexOf(params.matchText, offset);
      if (start < 0) throw new Error(`Occurrence ${occurrence} of matchText was not found.`);
      offset = start + params.matchText.length;
    }
    end = offset;
  }
  if (
    start === undefined ||
    end === undefined ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start ||
    end > characters.length
  ) {
    throw new Error(`Use start < end in the UTF-16 index range 0–${characters.length}.`);
  }
  const splitsSurrogate = (offset: number) => {
    const before = characters.charCodeAt(offset - 1);
    const after = characters.charCodeAt(offset);
    return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
  };
  if (splitsSurrogate(start) || splitsSurrogate(end))
    throw new Error("Range boundaries must not split a Unicode surrogate pair.");
  return [start, end];
}

async function applyRange(params: RangeStyle) {
  const node = await scene(params.nodeId);
  if (node.type !== "TEXT") throw new Error(`${node.id} is not a text node.`);
  const characters = node.characters;
  const [start, end] = rangeOf(characters, params);
  const fonts = node.getRangeAllFontNames(start, end);
  const changes =
    params.fontFamily !== undefined || params.fontStyle !== undefined
      ? node.getStyledTextSegments(["fontName"], start, end).map((segment) => {
          const family = params.fontFamily ?? segment.fontName.family;
          const style = params.fontStyle ?? segment.fontName.style;
          const font =
            family === segment.fontName.family && style === segment.fontName.style
              ? segment.fontName
              : { family, style };
          return { start: Math.max(start, segment.start), end: Math.min(end, segment.end), font };
        })
      : [];
  const fill = params.fillColor === undefined ? undefined : solid(params.fillColor);
  await loadFonts([...fonts, ...changes.map(({ font }) => font)]);
  if (node.characters !== characters)
    throw new Error("Text changed while loading fonts; read it again and retry.");
  for (const change of changes) node.setRangeFontName(change.start, change.end, change.font);
  if (params.fontSize !== undefined) node.setRangeFontSize(start, end, params.fontSize);
  if (fill) node.setRangeFills(start, end, [fill]);
  if (params.textDecoration !== undefined)
    node.setRangeTextDecoration(start, end, params.textDecoration);
  if (params.textCase !== undefined) node.setRangeTextCase(start, end, params.textCase);
  if (params.letterSpacing !== undefined)
    node.setRangeLetterSpacing(start, end, toLetterSpacing(params.letterSpacing));
  if (params.lineHeight !== undefined)
    node.setRangeLineHeight(start, end, toLineHeight(params.lineHeight));
  if (params.hyperlinkUrl !== undefined) {
    node.setRangeHyperlink(
      start,
      end,
      params.hyperlinkUrl ? { type: "URL", value: params.hyperlinkUrl } : null
    );
  }
  return { nodeId: node.id, start, end, text: characters.slice(start, end) };
}

async function exportAssets(params: CommandParams["export_node_assets"]) {
  const node = await scene(params.nodeId);
  const { format = "PNG", scale = 1, includeImageFills } = params;
  if (typeof node.exportAsync !== "function")
    throw new Error(`${node.id} does not support export.`);
  let bytes: Uint8Array;
  switch (format) {
    case "PNG":
    case "JPG":
      bytes = await node.exportAsync({ format, constraint: { type: "SCALE", value: scale } });
      break;
    case "SVG":
    case "PDF":
      if (scale !== 1) throw new Error(`${format} exports are at native scale.`);
      bytes = await node.exportAsync({ format });
      break;
    case "MP4":
    case "GIF":
    case "WEBM": {
      if (
        scale !== 0.5 &&
        scale !== 0.75 &&
        scale !== 1 &&
        scale !== 1.5 &&
        scale !== 2 &&
        scale !== 3 &&
        scale !== 4
      ) {
        throw new Error("Video export scale must be 0.5, 0.75, 1, 1.5, 2, 3 or 4.");
      }
      const constraint: VideoExportConstraint = { type: "SCALE", value: scale };
      try {
        bytes = await node.exportAsync({ format, constraint });
      } catch (error) {
        throw new Error(
          `${format} export is not available for this Figma client, node or plan: ${String(error)}`
        );
      }
      break;
    }
    default:
      throw new Error(`Unsupported export format: ${format}`);
  }
  const imageFills = [];
  if (includeImageFills) {
    const hashes = new Map<string, Set<string>>();
    const pending = [node];
    const collect = (paints: readonly Paint[] | typeof figma.mixed, id: string) => {
      if (paints === figma.mixed) return;
      for (const paint of paints) {
        if (paint.type !== "IMAGE" || !paint.imageHash) continue;
        const owners = hashes.get(paint.imageHash) ?? new Set<string>();
        owners.add(id);
        hashes.set(paint.imageHash, owners);
      }
    };
    while (pending.length) {
      const current = pending.pop()!;
      if ("fills" in current) collect(current.fills, current.id);
      if (current.type === "TEXT" && current.fills === figma.mixed && current.characters.length) {
        for (const range of current.getStyledTextSegments(["fills"]))
          collect(range.fills, current.id);
      }
      if ("children" in current) for (const child of current.children) pending.push(child);
    }
    for (const [imageHash, owners] of hashes) {
      const info = { imageHash, nodeIds: [...owners] };
      const image = figma.getImageByHash(imageHash);
      if (!image) {
        imageFills.push({ ...info, unavailable: true });
        continue;
      }
      try {
        const original = await image.getBytesAsync();
        imageFills.push({
          ...info,
          byteLength: original.length,
          base64: figma.base64Encode(original),
        });
      } catch (error) {
        imageFills.push({ ...info, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return {
    ...nodeInfo(node),
    format,
    scale,
    byteLength: bytes.length,
    base64: figma.base64Encode(bytes),
    ...(includeImageFills ? { imageFills } : {}),
  };
}

const handlers: CommandHandlers = {
  async create_variable_collection({ name, modes }) {
    if (modes && new Set(modes).size !== modes.length)
      throw new Error("Mode names must be distinct.");
    const item = figma.variables.createVariableCollection(name);
    try {
      if (modes?.length) {
        item.renameMode(item.defaultModeId, modes[0]);
        for (const mode of modes.slice(1)) item.addMode(mode);
      }
      return {
        collectionId: item.id,
        key: item.key,
        name: item.name,
        defaultModeId: item.defaultModeId,
        modes: item.modes,
      };
    } catch (error) {
      item.remove();
      const limit = /limited to (\d+) modes? only/i.exec(String(error))?.[1];
      if (limit)
        throw new Error(
          `This Figma plan allows ${limit} mode(s) per collection; retry with fewer modes. No collection was created.`
        );
      throw error;
    }
  },
  async create_variable({ collectionId, name, resolvedType, value, modeId, description }) {
    const owner = await collection(collectionId);
    local(owner);
    if (owner.isExtension)
      throw new Error("Create variables in the base collection, not its extension.");
    const mode = modeOf(owner, modeId);
    const initial = value === undefined ? undefined : variableValue(resolvedType, value);
    const item = figma.variables.createVariable(name, owner, resolvedType);
    try {
      if (description !== undefined) item.description = description;
      if (initial !== undefined) item.setValueForMode(mode.modeId, initial);
      return variableInfo(item);
    } catch (error) {
      item.remove();
      throw error;
    }
  },
  async set_variable_value({ variableId, modeId, modeName, value, aliasVariableId }) {
    if ((value === undefined) === (aliasVariableId === undefined))
      throw new Error("Provide exactly one of value or aliasVariableId.");
    if (modeId !== undefined && modeName !== undefined)
      throw new Error("Use modeId or modeName, not both.");
    const item = await variable(variableId);
    local(item);
    const owner = await collection(item.variableCollectionId);
    const mode = modeOf(owner, modeId, modeName);
    let next: VariableValue;
    if (aliasVariableId !== undefined) {
      const target = await variable(aliasVariableId);
      if (target.id === item.id) throw new Error("A variable cannot alias itself.");
      if (target.resolvedType !== item.resolvedType)
        throw new Error(`Alias target must be of type ${item.resolvedType}.`);
      next = figma.variables.createVariableAlias(target);
    } else {
      next = variableValue(item.resolvedType, value!);
    }
    item.setValueForMode(mode.modeId, next);
    return { ...variableInfo(item), modeId: mode.modeId, modeName: mode.name, value: next };
  },
  async bind_variable({ nodeId, field, variableId, paintIndex = 0 }) {
    const node = await scene(nodeId);
    const item = variableId === null ? null : await variable(variableId);
    if (field === "fills" || field === "strokes") {
      requireCapability(node, field);
      if (item && item.resolvedType !== "COLOR")
        throw new Error("Paint bindings require a COLOR variable.");
      if (node.type === "TEXT" && field === "fills") await loadFonts(textFonts(node));
      const current = node[field];
      if (current === figma.mixed)
        throw new Error("Choose a layer with non-mixed paints before binding a paint.");
      const paints = [...current];
      const paint = paints[paintIndex];
      if (!paint || paint.type !== "SOLID")
        throw new Error(`${field}[${paintIndex}] must be an existing solid paint.`);
      paints[paintIndex] = figma.variables.setBoundVariableForPaint(paint, "color", item);
      node[field] = paints;
      return { nodeId, field, paintIndex, variableId };
    }
    // Figma exposes font family and style through fontName, but binds them by their own field names.
    const property = field === "fontFamily" || field === "fontStyle" ? "fontName" : field;
    if (!(property in node) || typeof node.setBoundVariable !== "function") {
      throw new Error(`${node.type} does not support the binding field ${field}.`);
    }
    if (node.type === "TEXT") await loadFonts(textFonts(node));
    node.setBoundVariable(field, item);
    return { nodeId, field, variableId, boundVariables: node.boundVariables };
  },
  async delete_variable({ variableId, confirm }) {
    confirmDelete(confirm);
    const item = await variable(variableId);
    local(item);
    item.remove();
    return { variableId, deleted: true };
  },
  async delete_variable_collection({ collectionId, confirm }) {
    confirmDelete(confirm);
    const item = await collection(collectionId);
    local(item);
    const variableIds = item.variableIds;
    item.remove();
    return { collectionId, variableIds, deleted: true };
  },
  get_selection_variables: selectionVariables,
  async create_instance({ componentId, componentKey, ...params }) {
    const parent = params.parentId !== undefined ? await container(params.parentId) : undefined;
    const source = await component(componentId, componentKey);
    const node = source.createInstance();
    try {
      place(node, params, parent);
      return {
        ...nodeInfo(node),
        componentId: source.id,
        componentKey: source.key,
        componentProperties: node.componentProperties,
      };
    } catch (error) {
      node.remove();
      throw error;
    }
  },
  async swap_instance({ instanceId, newComponentId, newComponentKey }) {
    const node = await instance(instanceId);
    const target = await component(newComponentId, newComponentKey);
    node.swapComponent(target);
    return {
      ...nodeInfo(node),
      componentId: target.id,
      componentKey: target.key,
      componentProperties: node.componentProperties,
    };
  },
  async set_instance_properties({ instanceId, properties }) {
    const node = await instance(instanceId);
    const current = node.componentProperties;
    for (const [key, value] of Object.entries(properties)) {
      if (!Object.prototype.hasOwnProperty.call(current, key))
        throw new Error(`Property ${key} was not found; use the exact Figma key.`);
      if ((current[key].type === "BOOLEAN") !== (typeof value === "boolean")) {
        throw new Error(`Value for ${key} does not match ${current[key].type}.`);
      }
    }
    node.setProperties(properties);
    return { ...nodeInfo(node), componentProperties: node.componentProperties };
  },
  async detach_instance({ instanceId }) {
    const node = (await instance(instanceId)).detachInstance();
    return { ...nodeInfo(node), detachedInstanceId: instanceId };
  },
  manage_component_properties: componentProperties,
  async create_style({ styleType, ...params }) {
    if (!Object.prototype.hasOwnProperty.call(styleCreators, styleType))
      throw new Error(`Unsupported style type: ${styleType}`);
    const style = styleCreators[styleType]();
    try {
      return await updateStyle(style, params);
    } catch (error) {
      style.remove();
      throw error;
    }
  },
  async update_style({ styleId, ...params }) {
    const style = await findStyle(styleId);
    local(style);
    return updateStyle(style, params);
  },
  apply_style: applyStyle,
  async delete_style({ styleId, confirm }) {
    confirmDelete(confirm);
    const style = await findStyle(styleId);
    local(style);
    style.remove();
    return { styleId, deleted: true };
  },
  async boolean_operation({ operation, nodeIds, name }) {
    const { nodes, parent } = await siblings(nodeIds, 2);
    let result: BooleanOperationNode;
    switch (operation) {
      case "UNION":
        result = figma.union(nodes, parent);
        break;
      case "SUBTRACT":
        result = figma.subtract(nodes, parent);
        break;
      case "INTERSECT":
        result = figma.intersect(nodes, parent);
        break;
      case "EXCLUDE":
        result = figma.exclude(nodes, parent);
        break;
      default:
        throw new Error(`Unsupported boolean operation: ${operation}`);
    }
    if (name !== undefined) result.name = name;
    return { ...nodeInfo(result), operation, sourceNodeIds: nodeIds };
  },
  async flatten_nodes({ nodeIds, name }) {
    const { nodes, parent } = await siblings(nodeIds, 1);
    const result = figma.flatten(nodes, parent);
    if (name !== undefined) result.name = name;
    return { ...nodeInfo(result), sourceNodeIds: nodeIds };
  },
  async set_mask({ nodeId, isMask, maskType }) {
    const node = await scene(nodeId);
    requireCapability(node, "isMask");
    requireCapability(node, "maskType");
    if (maskType !== undefined) node.maskType = maskType;
    node.isMask = isMask;
    return { nodeId, isMask: node.isMask, maskType: node.maskType };
  },
  async set_vector_paths({ nodeId, paths, fillColor, strokeColor, strokeWeight, ...params }) {
    const existing = nodeId === undefined ? undefined : await scene(nodeId);
    if (existing && existing.type !== "VECTOR") throw new Error(`${nodeId} is not a vector node.`);
    if (!paths?.length) throw new Error("Provide at least one vector path.");
    const vectorPaths = paths.map(({ data, windingRule = "NONZERO" }) => ({ data, windingRule }));
    const fill = fillColor === undefined ? undefined : solid(fillColor);
    const stroke = strokeColor === undefined ? undefined : solid(strokeColor);
    const parent = params.parentId === undefined ? undefined : await container(params.parentId);
    const node = existing ?? figma.createVector();
    try {
      node.vectorPaths = vectorPaths;
      if (fill) node.fills = [fill];
      if (stroke) node.strokes = [stroke];
      if (strokeWeight !== undefined) node.strokeWeight = strokeWeight;
      place(node, params, parent);
      return { ...nodeInfo(node), pathCount: node.vectorPaths.length };
    } catch (error) {
      if (!existing) node.remove();
      throw error;
    }
  },
  async update_image_fill({ nodeId, imageBase64, scaleMode, paintIndex, opacity }) {
    const node = await scene(nodeId);
    requireCapability(node, "fills");
    if (node.type === "TEXT") await loadFonts(textFonts(node));
    const current = node.fills;
    if (current === figma.mixed)
      throw new Error("Cannot update a mixed text fill; use a layer with uniform paints.");
    const fills = [...current];
    const firstImage = fills.findIndex((paint) => paint.type === "IMAGE");
    const index = paintIndex ?? (firstImage < 0 ? fills.length : firstImage);
    if (!Number.isInteger(index) || index < 0 || index > fills.length)
      throw new Error(`paintIndex must be between 0 and ${fills.length}.`);
    if (
      typeof imageBase64 !== "string" ||
      !imageBase64 ||
      imageBase64.length > 4 * Math.ceil((32 * 1024 * 1024) / 3)
    ) {
      throw new Error("Provide base64 image bytes (maximum 32 MiB decoded).");
    }
    const bytes = figma.base64Decode(imageBase64);
    if (bytes.length === 0 || bytes.length > 32 * 1024 * 1024)
      throw new Error("Image must be between 1 byte and 32 MiB.");
    const image = figma.createImage(bytes);
    const existing = fills[index];
    const previous = existing?.type === "IMAGE" ? existing : undefined;
    const mode = scaleMode ?? previous?.scaleMode ?? "FILL";
    const paint: ImagePaint = {
      type: "IMAGE",
      imageHash: image.hash,
      scaleMode: mode,
      opacity: opacity ?? existing?.opacity ?? 1,
      visible: existing?.visible,
      blendMode: existing?.blendMode,
      filters: previous?.filters,
      ...(mode === "CROP"
        ? {
            imageTransform: previous?.imageTransform ?? [
              [1, 0, 0],
              [0, 1, 0],
            ],
          }
        : {}),
      ...(mode === "TILE" ? { scalingFactor: previous?.scalingFactor ?? 1 } : {}),
      ...(mode !== "CROP" && previous?.rotation !== undefined
        ? { rotation: previous.rotation }
        : {}),
    };
    fills[index] = paint;
    node.fills = fills;
    return {
      nodeId,
      paintIndex: index,
      imageHash: image.hash,
      scaleMode: mode,
      opacity: paint.opacity,
    };
  },
  async set_node_lock({ nodeIds, locked }) {
    if (typeof locked !== "boolean") throw new Error("locked must be a boolean.");
    const nodes = await Promise.all(nodeIds.map(scene));
    for (const node of nodes) node.locked = locked;
    return { nodeIds, locked };
  },
  async reorder_node({ nodeId, position, index }) {
    if ((position === undefined) === (index === undefined))
      throw new Error("Provide exactly one of position or index.");
    const node = await scene(nodeId);
    if (!node.parent) throw new Error(`${nodeId} does not have a parent.`);
    const parent = await container(node.parent.id);
    const current = parent.children.findIndex((child) => child.id === nodeId);
    const last = parent.children.length - 1;
    if (current === -1) throw new Error(`${nodeId} is no longer a child of ${parent.id}.`);
    const target =
      index ??
      (position === "front"
        ? last
        : position === "back"
          ? 0
          : position === "forward"
            ? Math.min(current + 1, last)
            : position === "backward"
              ? Math.max(0, current - 1)
              : -1);
    if (!Number.isInteger(target) || target < 0 || target > last)
      throw new Error(`Index must be between 0 and ${last}.`);
    const actual = () => parent.children.findIndex((child) => child.id === nodeId);
    if (current !== target) {
      parent.insertChild(target, node);
      // Some insertion implementations interpret a forward move against the old array.
      if (current < target && actual() === target - 1) parent.insertChild(target + 1, node);
    }
    if (actual() !== target)
      throw new Error(
        `Figma did not move ${nodeId} to sibling index ${target}; current index is ${actual()}.`
      );
    return { nodeId, parentId: parent.id, oldIndex: current, index: target };
  },
  set_text_range_style: applyRange,
  async get_node_css({ nodeId }) {
    const node = await scene(nodeId);
    const layout =
      "layoutMode" in node
        ? {
            layoutMode: node.layoutMode,
            layoutSizingHorizontal: node.layoutSizingHorizontal,
            layoutSizingVertical: node.layoutSizingVertical,
            ...(node.layoutMode !== "NONE"
              ? {
                  primaryAxisAlignItems: node.primaryAxisAlignItems,
                  counterAxisAlignItems: node.counterAxisAlignItems,
                  itemSpacing: node.itemSpacing,
                  padding: {
                    left: node.paddingLeft,
                    right: node.paddingRight,
                    top: node.paddingTop,
                    bottom: node.paddingBottom,
                  },
                }
              : {}),
          }
        : undefined;
    return {
      ...nodeInfo(node),
      css: await node.getCSSAsync(),
      layout,
      boundVariables: node.boundVariables ?? {},
    };
  },
  async get_annotations({ nodeId }) {
    const node = await scene(nodeId);
    requireCapability(node, "annotations");
    return { nodeId, annotations: node.annotations };
  },
  async set_annotations({ nodeId, annotations }) {
    const node = await scene(nodeId);
    requireCapability(node, "annotations");
    node.annotations = annotations;
    return { nodeId, annotations: node.annotations };
  },
  async get_dev_resources({ nodeId }) {
    const node = await scene(nodeId);
    if (!("getDevResourcesAsync" in node))
      throw new Error(`${nodeId} does not support dev resources.`);
    return { nodeId, resources: await node.getDevResourcesAsync() };
  },
  async set_dev_resources({ nodeId, action, url, name }) {
    const node = await scene(nodeId);
    if (!("getDevResourcesAsync" in node))
      throw new Error(`${nodeId} does not support dev resources.`);
    switch (action) {
      case "add":
        await node.addDevResourceAsync(url, name);
        break;
      case "edit":
        if (name === undefined) throw new Error("Editing a dev resource requires name.");
        await node.editDevResourceAsync(url, { name });
        break;
      case "delete":
        await node.deleteDevResourceAsync(url);
        break;
      default:
        throw new Error(`Unsupported dev resource action: ${action}`);
    }
    return { nodeId, action, resources: await node.getDevResourcesAsync() };
  },
  export_node_assets: exportAssets,
  async save_version({ title, description }) {
    const version = await figma.saveVersionHistoryAsync(title, description);
    if (!version)
      throw new Error("Figma did not save a version; check the file is writable and try again.");
    return { versionId: version.id, title, description };
  },
};

export async function handleExtendedCommand(
  type: string,
  params: Record<string, unknown> = {}
): Promise<{ data: unknown } | undefined> {
  if (!Object.prototype.hasOwnProperty.call(handlers, type)) return undefined;
  const command = type as CommandName;
  if (!READ_COMMANDS.has(command) && figma.editorType === "dev") {
    throw new Error(
      `${type} requires an editable file. Switch from Dev Mode to the design editor and retry.`
    );
  }
  if (
    DESIGN_ONLY_COMMANDS.has(command) &&
    figma.editorType !== "figma" &&
    figma.editorType !== "dev"
  ) {
    throw new Error(`${type} is not available in ${figma.editorType}; open a Figma Design file.`);
  }
  // Server validates the corresponding shape before sending this request.
  const handle = handlers[command] as (
    commandParams: CommandParams[CommandName]
  ) => Promise<unknown>;
  return { data: await handle(params as CommandParams[CommandName]) };
}
