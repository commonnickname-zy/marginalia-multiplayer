import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// The first render of a file can take seconds while every core is busy. Only failing waits last longer.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
});
