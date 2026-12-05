import { z } from "zod";
import type { RpcValidation } from "./schema.js";

export const MAX_EXTENDED_IMAGE_BYTES = 32 * 1024 * 1024;
const number = z.number().finite();
const nonnegative = number.nonnegative();
const positive = number.positive();
const integer = number.int().nonnegative();
const unit = number.min(0).max(1);
const id = z.string().min(1);
const nodeId = z
  .string()
  .regex(
    /^(?:\d+:\d+|I\d+:\d+(?:;\d+:\d+)+)$/,
    "Use a Figma node ID such as 4029:12345 or I12740:17806;12740:17793"
  );
const fileKey = id
  .optional()
  .describe("Connected Figma file key; required when multiple files are connected.");
const name = id.refine((value) => value.trim().length > 0, "Name must not be blank");
const textCase = z.enum(["ORIGINAL", "UPPER", "LOWER", "TITLE", "SMALL_CAPS", "SMALL_CAPS_FORCED"]);
const textDecoration = z.enum(["NONE", "UNDERLINE", "STRIKETHROUGH"]);
const opacity = unit.describe("Opacity from 0 to 1");
const color = z
  .union([
    z.string().regex(/^#(?:[\da-f]{6}|[\da-f]{8})$/i, "Use #RRGGBB or #RRGGBBAA"),
    z.object({ r: unit, g: unit, b: unit, a: unit.optional() }),
  ])
  .describe("Hex color or RGB(A) channels in the range 0–1");
const literal = z.union([z.string(), number, z.boolean(), color]);
const propertyValue = z.union([z.string(), z.boolean()]);
const resolvedType = z.enum(["COLOR", "FLOAT", "STRING", "BOOLEAN"]);
const propertyType = z.enum(["BOOLEAN", "TEXT", "INSTANCE_SWAP", "VARIANT"]);
const imageScaleMode = z.enum(["FILL", "FIT", "CROP", "TILE"]);
const blendMode = z.enum([
  "NORMAL",
  "DARKEN",
  "MULTIPLY",
  "LINEAR_BURN",
  "COLOR_BURN",
  "LIGHTEN",
  "SCREEN",
  "LINEAR_DODGE",
  "COLOR_DODGE",
  "OVERLAY",
  "SOFT_LIGHT",
  "HARD_LIGHT",
  "DIFFERENCE",
  "EXCLUSION",
  "HUE",
  "SATURATION",
  "COLOR",
  "LUMINOSITY",
]);
const pair = z.object({ x: number, y: number });
const row = z.tuple([number, number, number]);
const transform = z.tuple([row, row]);
const paintBase = {
  visible: z.boolean().optional(),
  opacity: opacity.optional(),
  blendMode: blendMode.optional(),
};
const gradientStop = z.object({ position: unit, color, opacity: opacity.optional() });
const paint = z.union([
  z.object({ ...paintBase, type: z.literal("SOLID"), color }),
  z.object({
    ...paintBase,
    type: z.enum(["GRADIENT_LINEAR", "GRADIENT_RADIAL", "GRADIENT_ANGULAR", "GRADIENT_DIAMOND"]),
    gradientStops: z.array(gradientStop).min(2),
    gradientTransform: transform.optional(),
  }),
  z.object({
    ...paintBase,
    type: z.literal("IMAGE"),
    imageHash: id,
    scaleMode: imageScaleMode.optional(),
    imageTransform: transform.optional(),
    scalingFactor: positive.optional(),
    rotation: number.optional(),
  }),
]);
const shadow = {
  radius: nonnegative,
  visible: z.boolean().optional(),
  color,
  offset: pair,
  opacity: opacity.optional(),
  spread: number.optional(),
  blendMode: blendMode.optional(),
};
const effect = z.union([
  z.object({
    ...shadow,
    type: z.literal("DROP_SHADOW"),
    showShadowBehindNode: z.boolean().optional(),
  }),
  z.object({ ...shadow, type: z.literal("INNER_SHADOW") }),
  z.object({
    type: z.enum(["LAYER_BLUR", "BACKGROUND_BLUR"]),
    radius: nonnegative,
    visible: z.boolean().optional(),
    blurType: z.literal("NORMAL").optional(),
  }),
  z.object({
    type: z.enum(["LAYER_BLUR", "BACKGROUND_BLUR"]),
    radius: nonnegative,
    visible: z.boolean().optional(),
    blurType: z.literal("PROGRESSIVE"),
    startRadius: nonnegative,
    startOffset: pair,
    endOffset: pair,
  }),
]);
const grid = z.union([
  z.object({
    pattern: z.literal("GRID"),
    sectionSize: positive,
    visible: z.boolean().optional(),
    color: color.optional(),
  }),
  z.object({
    pattern: z.enum(["ROWS", "COLUMNS"]),
    alignment: z.enum(["MIN", "MAX", "STRETCH", "CENTER"]),
    gutterSize: nonnegative,
    count: z.union([integer.min(1), z.literal("AUTO")]),
    sectionSize: positive.optional(),
    offset: number.optional(),
    visible: z.boolean().optional(),
    color: color.optional(),
  }),
]);
const letterSpacing = z.union([
  number,
  z.object({ unit: z.enum(["PIXELS", "PERCENT"]), value: number }),
]);
const lineHeight = z.union([
  nonnegative,
  z.object({ unit: z.literal("AUTO") }),
  z.object({ unit: z.enum(["PIXELS", "PERCENT"]), value: nonnegative }),
]);
const textStyle = z
  .object({
    fontName: z.object({ family: name, style: name }).optional(),
    fontFamily: name.optional(),
    fontStyle: name.optional(),
    fontSize: number.min(1).optional(),
    textDecoration: textDecoration.optional(),
    textCase: textCase.optional(),
    letterSpacing: letterSpacing.optional(),
    lineHeight: lineHeight.optional(),
    paragraphIndent: nonnegative.optional(),
    paragraphSpacing: nonnegative.optional(),
    listSpacing: nonnegative.optional(),
    leadingTrim: z.enum(["CAP_HEIGHT", "NONE"]).optional(),
    textWrapStyle: z.enum(["AUTO", "BALANCE", "PRETTY"]).optional(),
    hangingPunctuation: z.boolean().optional(),
    hangingList: z.boolean().optional(),
  })
  .strict();
const styleFields = {
  name: name.optional(),
  description: z.string().optional(),
  paints: z
    .array(paint)
    .optional()
    .describe("SOLID, GRADIENT_* or IMAGE paints (existing imageHash)"),
  text: textStyle
    .optional()
    .describe("Typography; numeric letterSpacing and lineHeight are pixels"),
  effects: z
    .array(effect)
    .optional()
    .describe("Drop/inner shadows and normal/progressive layer or background blurs"),
  layoutGrids: z
    .array(grid)
    .optional()
    .describe("GRID, ROWS or COLUMNS; use count: AUTO for automatic rows/columns"),
};
const nodePosition = {
  parentId: nodeId.optional(),
  name: name.optional(),
  x: number.optional(),
  y: number.optional(),
};
const bindingField = z.enum([
  "height",
  "width",
  "characters",
  "itemSpacing",
  "paddingLeft",
  "paddingRight",
  "paddingTop",
  "paddingBottom",
  "visible",
  "cornerRadius",
  "topLeftRadius",
  "topRightRadius",
  "bottomLeftRadius",
  "bottomRightRadius",
  "minWidth",
  "maxWidth",
  "minHeight",
  "maxHeight",
  "counterAxisSpacing",
  "strokeWeight",
  "strokeTopWeight",
  "strokeRightWeight",
  "strokeBottomWeight",
  "strokeLeftWeight",
  "opacity",
  "gridRowGap",
  "gridColumnGap",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "paragraphSpacing",
  "paragraphIndent",
  "fills",
  "strokes",
]);
const annotationProperty = z.enum([
  "width",
  "height",
  "maxWidth",
  "minWidth",
  "maxHeight",
  "minHeight",
  "fills",
  "strokes",
  "effects",
  "strokeWeight",
  "cornerRadius",
  "textStyleId",
  "textAlignHorizontal",
  "fontFamily",
  "fontStyle",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "itemSpacing",
  "padding",
  "layoutMode",
  "alignItems",
  "opacity",
  "mainComponent",
  "gridRowGap",
  "gridColumnGap",
  "gridRowCount",
  "gridColumnCount",
  "gridRowAnchorIndex",
  "gridColumnAnchorIndex",
  "gridRowSpan",
  "gridColumnSpan",
]);
const annotation = z.object({
  label: z.string().optional(),
  labelMarkdown: z.string().optional(),
  properties: z.array(z.object({ type: annotationProperty })).optional(),
  categoryId: id.optional(),
});
const imageBase64 = id
  .max(4 * Math.ceil(MAX_EXTENDED_IMAGE_BYTES / 3) + 128)
  .describe("Raw base64 image bytes or an image data URI; maximum decoded size: 32 MiB");
const webUrl = z
  .string()
  .url()
  .refine((url) => /^https?:\/\//i.test(url), "Use an HTTP or HTTPS URL");
const imageFields = {
  nodeId,
  scaleMode: imageScaleMode.optional(),
  paintIndex: integer.optional(),
  opacity: opacity.optional(),
};
const exportFields = {
  nodeId,
  format: z.enum(["PNG", "JPG", "SVG", "PDF", "MP4", "GIF", "WEBM"]).optional(),
  scale: positive.optional(),
  includeImageFills: z.boolean().optional(),
};
const object = <S extends z.ZodRawShape>(shape: S) => z.object({ ...shape, fileKey }).strict();
const xor = (left: unknown, right: unknown) => (left !== undefined) !== (right !== undefined);
const hasValue = (type: z.infer<typeof resolvedType>, value: z.infer<typeof literal>) => {
  switch (type) {
    case "COLOR":
      return color.safeParse(value).success;
    case "FLOAT":
      return typeof value === "number";
    case "STRING":
      return typeof value === "string";
    case "BOOLEAN":
      return typeof value === "boolean";
  }
};
const validExportScale = ({ format, scale }: { format?: string; scale?: number }) =>
  scale === undefined ||
  (format === "SVG" || format === "PDF"
    ? scale === 1
    : format === "MP4" || format === "GIF" || format === "WEBM"
      ? [0.5, 0.75, 1, 1.5, 2, 3, 4].includes(scale)
      : true);

export const extendedPluginSchemas = {
  create_variable_collection: object({ name, modes: z.array(name).min(1).optional() }).refine(
    (p) => !p.modes || new Set(p.modes).size === p.modes.length,
    "Mode names must be distinct"
  ),
  create_variable: object({
    collectionId: id,
    name,
    resolvedType,
    value: literal.optional(),
    modeId: id.optional(),
    description: z.string().optional(),
  })
    .refine((p) => p.modeId === undefined || p.value !== undefined, "modeId requires value")
    .refine(
      (p) => p.value === undefined || hasValue(p.resolvedType, p.value),
      "Value must match resolvedType"
    ),
  set_variable_value: object({
    variableId: id,
    modeId: id.optional(),
    modeName: name.optional(),
    value: literal.optional(),
    aliasVariableId: id.optional(),
  })
    .refine(
      (p) => p.modeId === undefined || p.modeName === undefined,
      "Use modeId or modeName, not both"
    )
    .refine(
      (p) => xor(p.value, p.aliasVariableId),
      "Provide exactly one of value or aliasVariableId"
    ),
  bind_variable: object({
    nodeId,
    field: bindingField,
    variableId: id.nullable(),
    paintIndex: integer.optional(),
  }).refine(
    (p) => p.paintIndex === undefined || p.field === "fills" || p.field === "strokes",
    "paintIndex applies only to fills/strokes"
  ),
  delete_variable: object({ variableId: id, confirm: z.literal(true) }),
  delete_variable_collection: object({ collectionId: id, confirm: z.literal(true) }),
  get_selection_variables: object({ nodeId: nodeId.optional(), maxDepth: integer.optional() }),
  create_instance: object({
    componentId: nodeId.optional(),
    componentKey: id.optional(),
    ...nodePosition,
  }).refine(
    (p) => xor(p.componentId, p.componentKey),
    "Provide exactly one of componentId or componentKey"
  ),
  swap_instance: object({
    instanceId: nodeId,
    newComponentId: nodeId.optional(),
    newComponentKey: id.optional(),
  }).refine(
    (p) => xor(p.newComponentId, p.newComponentKey),
    "Provide exactly one of newComponentId or newComponentKey"
  ),
  set_instance_properties: object({
    instanceId: nodeId,
    properties: z.record(z.string(), propertyValue),
  }).refine(
    (p) => Object.keys(p.properties).length > 0,
    "Provide at least one property by its exact Figma key"
  ),
  detach_instance: object({ instanceId: nodeId }),
  manage_component_properties: object({
    componentId: nodeId,
    action: z.enum(["add", "edit", "delete"]),
    propertyName: name,
    propertyType: propertyType.optional(),
    defaultValue: propertyValue.optional(),
  })
    .refine(
      (p) => p.action !== "add" || (p.propertyType !== undefined && p.defaultValue !== undefined),
      "Adding a property requires propertyType and defaultValue"
    )
    .refine(
      (p) => p.action !== "edit" || p.defaultValue !== undefined,
      "Editing a property requires defaultValue"
    ),
  create_style: object({
    styleType: z.enum(["paint", "text", "effect", "grid"]),
    ...styleFields,
    name,
  }).refine(
    (p) =>
      (p.paints === undefined || p.styleType === "paint") &&
      (p.text === undefined || p.styleType === "text") &&
      (p.effects === undefined || p.styleType === "effect") &&
      (p.layoutGrids === undefined || p.styleType === "grid"),
    "Style data must match styleType"
  ),
  update_style: object({ styleId: id, ...styleFields }).refine(
    ({ styleId, fileKey, ...updates }) =>
      Object.values(updates).some((value) => value !== undefined),
    "Provide at least one style update"
  ),
  apply_style: object({
    nodeId,
    styleType: z.enum(["fill", "stroke", "text", "effect", "grid"]),
    styleId: z.string().describe("Figma style ID; empty string unlinks the style"),
  }),
  delete_style: object({ styleId: id, confirm: z.literal(true) }),
  boolean_operation: object({
    operation: z.enum(["UNION", "SUBTRACT", "INTERSECT", "EXCLUDE"]),
    nodeIds: z.array(nodeId).min(2),
    name: name.optional(),
  }),
  flatten_nodes: object({ nodeIds: z.array(nodeId).min(1), name: name.optional() }),
  set_mask: object({
    nodeId,
    isMask: z.boolean(),
    maskType: z.enum(["ALPHA", "VECTOR", "LUMINANCE"]).optional(),
  }),
  set_vector_paths: object({
    nodeId: nodeId.optional(),
    ...nodePosition,
    paths: z
      .array(
        z.object({
          data: name.describe("SVG path data (no surrounding SVG markup)"),
          windingRule: z.enum(["NONZERO", "EVENODD"]).optional(),
        })
      )
      .min(1),
    fillColor: color.optional(),
    strokeColor: color.optional(),
    strokeWeight: nonnegative.optional(),
  }),
  update_image_fill: object({
    ...imageFields,
    imageBase64: imageBase64.optional(),
    imagePath: id.optional(),
    imageUrl: webUrl.optional(),
  }).refine(
    (p) =>
      [p.imageBase64, p.imagePath, p.imageUrl].filter((source) => source !== undefined).length ===
      1,
    "Provide exactly one of imageBase64, imagePath or imageUrl"
  ),
  set_node_lock: object({ nodeIds: z.array(nodeId).min(1), locked: z.boolean() }),
  reorder_node: object({
    nodeId,
    position: z.enum(["front", "back", "forward", "backward"]).optional(),
    index: integer.optional().describe("Zero-based final sibling index; 0 is back"),
  }).refine((p) => xor(p.position, p.index), "Provide exactly one of position or index"),
  set_text_range_style: object({
    nodeId,
    start: integer.optional(),
    end: integer.optional(),
    matchText: id.optional(),
    occurrence: integer.min(1).optional().describe("1-based non-overlapping match; default 1"),
    fontFamily: name.optional(),
    fontStyle: name.optional(),
    fontSize: number.min(1).optional(),
    fillColor: color.optional(),
    textDecoration: textDecoration.optional(),
    textCase: textCase.optional(),
    letterSpacing: letterSpacing.optional(),
    lineHeight: lineHeight.optional(),
    hyperlinkUrl: z
      .union([z.string().url(), z.literal("")])
      .optional()
      .describe("URL, or empty string to remove the hyperlink"),
  })
    .refine(
      (p) =>
        p.matchText !== undefined
          ? p.start === undefined && p.end === undefined
          : p.occurrence === undefined &&
            p.start !== undefined &&
            p.end !== undefined &&
            p.end > p.start,
      "Use matchText with optional occurrence, or a start/end range with end > start"
    )
    .refine(
      ({ nodeId, start, end, matchText, occurrence, fileKey, ...style }) =>
        Object.values(style).some((value) => value !== undefined),
      "Provide at least one range style change"
    ),
  get_node_css: object({ nodeId }),
  get_annotations: object({ nodeId }),
  set_annotations: object({ nodeId, annotations: z.array(annotation) }),
  get_dev_resources: object({ nodeId }),
  set_dev_resources: object({
    nodeId,
    action: z.enum(["add", "edit", "delete"]),
    url: webUrl,
    name: name.optional(),
  }).refine(
    (p) => p.action !== "edit" || p.name !== undefined,
    "Editing a dev resource requires name"
  ),
  export_node_assets: object({ ...exportFields, outputPath: id.optional() }).refine(
    validExportScale,
    "SVG/PDF export at native scale; video scale must be 0.5, 0.75, 1, 1.5, 2, 3 or 4"
  ),
  save_version: object({ title: name, description: z.string().optional() }),
};

const imageWire = z.object({ ...imageFields, imageBase64 }).strict();
const exportWire = z.object(exportFields).strict().refine(validExportScale);

/** Optional leader RPC validation; all extended commands keep their IDs in params. */
export function validateExtendedPluginRpc(
  tool: string,
  params?: Record<string, unknown>
): RpcValidation | undefined {
  if (!Object.hasOwn(extendedPluginSchemas, tool)) return undefined;
  const name = tool as keyof typeof extendedPluginSchemas;
  const schema =
    name === "update_image_fill"
      ? imageWire
      : name === "export_node_assets"
        ? exportWire
        : extendedPluginSchemas[name];
  const result = schema.safeParse(params ?? {});
  if (!result.success) return { error: result.error.issues[0].message };
  const { fileKey: _fileKey, ...validated } = { fileKey: undefined, ...result.data };
  return { error: null, params: validated };
}
