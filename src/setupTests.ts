import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/dom'

// Sheet writes go through async IndexedDB; under parallel-suite load
// the default 1s waitFor budget was too tight and flaky persistence
// assertions timed out before the save landed. Poll longer instead of
// weakening assertions — waitFor still returns as soon as the
// condition holds.
configure({ asyncUtilTimeout: 5000 })
