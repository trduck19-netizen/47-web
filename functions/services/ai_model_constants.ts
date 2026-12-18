/**
 * functions/services/ai_model_constants.ts
 *
 * Leaf module (ZERO imports) holding default Gemini model identifiers.
 * Keeping these literals in an import-free file breaks the module-init TDZ hazard in the
 * `ai_router_service -> ai_knowledge_service -> d1_service -> ... -> gemini_ai_service`
 * import cycle (catalog S7.5): `gemini_ai_service` evaluates these at module load time.
 */
export const DEFAULT_LITE_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_STRONG_GEMINI_MODEL = 'gemini-3.6-flash';
export const DEFAULT_FALLBACK_GEMINI_MODEL = 'gemini-3.1-flash-lite';
