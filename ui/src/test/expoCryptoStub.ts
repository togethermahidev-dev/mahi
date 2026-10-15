/**
 * expo-crypto for the node test harness (jest.config.js): the real package is a native module the
 * harness can't load. Node's own randomUUID gives the same kind of id. A test that needs fixed ids
 * still mocks expo-crypto itself.
 */
export { randomUUID } from 'node:crypto';
