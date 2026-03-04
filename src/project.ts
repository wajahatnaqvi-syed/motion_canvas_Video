import {makeProject} from '@motion-canvas/core';

import example from './scenes/example?scene';
import variables from './variables.json';

export default makeProject({
  scenes: [example],
  variables,
});
