import { validateRunRequest } from './validation.js';

export async function createRun(store, input, options = {}) {
  const request = validateRunRequest(input);
  return store.createRun(request, options);
}
