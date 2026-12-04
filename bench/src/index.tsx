// Remotion entry (npx remotion render src/index.tsx Bench). sinemotion renders src/Bench.tsx directly with --remotion.
import React from 'react';
import {Composition, registerRoot} from 'remotion';
import Bench, {config} from './Bench';

registerRoot(() => <Composition id="Bench" component={Bench} {...config} />);
