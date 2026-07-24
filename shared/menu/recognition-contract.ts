import Ajv from "ajv";

export interface RecognizedOption {
  name: string;
  priceDeltaTwd: number;
}

export interface RecognizedOptionGroup {
  name: string;
  minSelect: number;
  maxSelect: number;
  options: RecognizedOption[];
}

export interface RecognizedItem {
  name: string;
  description: string | null;
  basePriceTwd: number;
  optionGroups: RecognizedOptionGroup[];
}

export interface RecognizedMenu {
  schemaVersion: 1;
  categories: Array<{ name: string; items: RecognizedItem[] }>;
  warnings: Array<{
    code: "missing_price" | "possible_duplicate" | "unclear_relationship";
    message: string;
  }>;
}

export const menuRecognitionJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["schemaVersion", "categories", "warnings"],
  properties: {
    schemaVersion: { type: "integer", const: 1 },
    categories: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "items"],
        properties: {
          name: { type: "string", minLength: 1 },
          items: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: [
                "name",
                "description",
                "basePriceTwd",
                "optionGroups",
              ],
              properties: {
                name: { type: "string", minLength: 1 },
                description: { type: ["string", "null"] },
                basePriceTwd: { type: "integer", minimum: 0 },
                optionGroups: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["name", "minSelect", "maxSelect", "options"],
                    properties: {
                      name: { type: "string", minLength: 1 },
                      minSelect: { type: "integer", minimum: 0 },
                      maxSelect: { type: "integer", minimum: 1 },
                      options: {
                        type: "array",
                        minItems: 1,
                        items: {
                          type: "object",
                          additionalProperties: false,
                          required: ["name", "priceDeltaTwd"],
                          properties: {
                            name: { type: "string", minLength: 1 },
                            priceDeltaTwd: { type: "integer", minimum: 0 },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    warnings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["code", "message"],
        properties: {
          code: {
            type: "string",
            enum: [
              "missing_price",
              "possible_duplicate",
              "unclear_relationship",
            ],
          },
          message: { type: "string", minLength: 1 },
        },
      },
    },
  },
} as const;

const validate = new Ajv({ allErrors: true }).compile(
  menuRecognitionJsonSchema,
);

export function assertRecognizedMenu(
  value: unknown,
): asserts value is RecognizedMenu {
  if (!validate(value)) {
    throw new Error(
      `Invalid recognized menu: ${JSON.stringify(validate.errors)}`,
    );
  }
}
