/** Make `window.sessionStorage` or `window.localStorage` throw the same SecurityError some browsers raise when storage is blocked. */
export function denyWindowStorage(name: 'sessionStorage' | 'localStorage') {
  Object.defineProperty(window, name, {
    configurable: true,
    get() {
      throw new DOMException(
        `Failed to read the '${name}' property from 'Window': Access is denied for this document.`,
        'SecurityError',
      );
    },
  });
}

export function restoreWindowStorage(name: 'sessionStorage' | 'localStorage', original: PropertyDescriptor | undefined) {
  if (original) Object.defineProperty(window, name, original);
}
