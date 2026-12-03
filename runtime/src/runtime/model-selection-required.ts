export const MODEL_SELECTION_REQUIRED_MESSAGE = "Select a model before sending a message.";
export const MODEL_SELECTION_REQUIRED_CODE = "model_selection_required";

/** A rollback-safe rejection caused by the current SDK conversation having no model. */
export class ModelSelectionRequiredError extends Error {
  constructor() {
    super(MODEL_SELECTION_REQUIRED_MESSAGE);
    this.name = "ModelSelectionRequiredError";
  }
}
