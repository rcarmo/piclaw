import { Type, type Static, type TObject } from "typebox";
import { Value } from "typebox/value";

const operations = {
  inspect: { info: "", metadata: "" },
  geometry: { resize: "width height fit", crop: "width height left top", rotate: "angle", flip: "", trim: "", extend: "extend_top extend_bottom extend_left extend_right extend_background", affine: "affine_matrix" },
  output: { convert: "", optimize: "", svg_render: "width height density" },
  layers: { composite: "overlay gravity", text: "text text_size text_color gravity", extract_channel: "channel", remove_alpha: "", unflatten: "" },
  color: { greyscale: "", modulate: "brightness saturation hue", contrast: "contrast", gamma: "gamma", tint: "tint_color", normalize: "", negate: "", clahe: "clahe_width clahe_height", threshold: "threshold_value" },
  filters: { blur: "sigma", sharpen: "sigma", median: "median_size" },
  animation: { frames: "output", spritesheet_to_gif: "direction frame_count width height delay loop output overwrite" },
} as const;

const workflows = {
  thumbnail: {
    description: "Fit a photo inside a 320 px box and encode WebP without enlargement.",
    calls: [{ action: "resize", input: "photo.jpg", output: "thumbnail.webp", width: 320, height: 320, fit: "inside", quality: 72, strip_metadata: true }],
  },
  convert_to_png: {
    description: "Convert a still image to PNG without losing transparency.",
    calls: [{ action: "convert", input: "artwork.webp", output: "artwork.png", strip_metadata: true }],
  },
  optimize_photo: {
    description: "Re-encode a JPEG at a lower quality without changing dimensions or overwriting the original.",
    calls: [{ action: "optimize", input: "photo.jpg", output: "optimized.jpg", quality: 75, strip_metadata: true }],
  },
  square_avatar: {
    description: "Center-crop a raster image for a square avatar and preserve transparency.",
    calls: [{ action: "resize", input: "portrait.png", output: "avatar.png", width: 256, height: 256, fit: "cover" }],
  },
  transparent_icon: {
    description: "Rasterize an SVG icon to a bounded transparent PNG; keep its aspect ratio.",
    calls: [{ action: "svg_render", input: "icon.svg", output: "icon.png", width: 192, height: 192, preserve_transparency: true }],
  },
  web_preview: {
    description: "Resize a screenshot and then label it. Use a new path for each output.",
    calls: [
      { action: "resize", input: "screenshot.png", output: "preview.webp", width: 1280, height: 720, fit: "inside", quality: 80 },
      { action: "text", input: "preview.webp", output: "labelled.webp", text: "Preview", gravity: "southeast" },
    ],
  },
  watermark: {
    description: "Place a transparent badge over a photo. Size the badge before compositing if necessary.",
    calls: [{ action: "composite", input: "photo.jpg", output: "watermarked.jpg", overlay: "badge.png", gravity: "southeast" }],
  },
  inspect_animation: {
    description: "Read frame metadata, then extract individual PNGs if there is more than one frame.",
    calls: [
      { action: "metadata", input: "animation.gif" },
      { action: "frames", input: "animation.gif", output: "animation-frames" },
    ],
  },
  spritesheet_gif: {
    description: "Split a horizontal strip into equally sized frames and loop the result.",
    calls: [{ action: "spritesheet_to_gif", input: "strip.png", output: "animation.gif", frame_count: 4, delay: 120, loop: 0 }],
  },
} as const;

const outputFields = "output format quality preserve_transparency overwrite animated strip_metadata";

export const ImageHelpParameters = Type.Object({
  operation: Type.Optional(Type.String({ maxLength: 40, description: "Primitive action name, e.g. resize." })),
  workflow: Type.Optional(Type.String({ maxLength: 40, description: "Recipe name, e.g. thumbnail." })),
}, { additionalProperties: false });

export const imageHelpDescription = "Discover image operations and recipes. Omit arguments for the index, or request help for one operation or workflow. Does not read or write files.";

export function describeImageHelp({ operation, workflow }: Static<typeof ImageHelpParameters>, schema: TObject, actions: readonly string[]) {
  const properties = schema.properties;
  const supports = (name: string) => actions.includes(name);
  const supportsWorkflow = (name: keyof typeof workflows) => workflows[name].calls.every(call =>
    supports(call.action) && Value.Check(schema, call));
  let details: Record<string, unknown>;
  if (operation && workflow) {
    details = { error: "Choose either an operation or a workflow." };
  } else if (operation) {
    const name = operation.trim().toLowerCase();
    const group = Object.entries(operations).find(([, list]) => Object.hasOwn(list, name) && supports(name));
    if (!group) details = { error: "Unknown image operation. Call image_help without arguments for the index.", operation: name };
    else {
      const [category, list] = group;
      const specific = (list as Record<string, string>)[name];
      const fields = `input ${specific} ${category === "inspect" || category === "animation" ? "" : outputFields}`.trim().split(/\s+/);
      details = { tool: "image_process", action: name, parameters: Object.fromEntries([...new Set(fields)].flatMap(field => {
        if (!Object.hasOwn(properties, field)) return [];
        const schema = properties[field];
        return [[field, { ...schema, required: field === "input" }]];
      })) };
    }
  } else if (workflow) {
    const name = workflow.trim().toLowerCase();
    details = Object.hasOwn(workflows, name) && supportsWorkflow(name as keyof typeof workflows)
      ? { workflow: name, tool: "image_process", ...workflows[name as keyof typeof workflows], note: "Replace the sample paths. Execute calls in order, and stop if a step fails." }
      : { error: "Unknown image workflow. Call image_help without arguments for the index.", workflow: name };
  } else {
    details = {
      operations: Object.fromEntries(Object.entries(operations).map(([name, list]) => [name, Object.keys(list).filter(supports)] as const).filter(([, list]) => list.length)),
      workflows: (Object.keys(workflows) as (keyof typeof workflows)[]).filter(supportsWorkflow),
      next: "Use image_help with operation or workflow for focused guidance, then call image_process.",
    };
  }
  return details;
}
