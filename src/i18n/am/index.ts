import type { Messages } from '..';
import { common } from './common';
import { shell } from './shell';
import { status } from './status';
import { validation } from './validation';
import { dashboard } from './dashboard';
import { production } from './production';
import { recipes } from './recipes';
import { inventory } from './inventory';
import { orders } from './orders';
import { quotes } from './quotes';
import { purchasing } from './purchasing';
import { insights } from './insights';
import { admin } from './admin';
import { finance } from './finance';
import { finance2 } from './finance2';
import { finance3 } from './finance3';
import { finance4 } from './finance4';
import { bills } from './bills';
import { finReports } from './finReports';
import { settlement } from './settlement';
import { payroll } from './payroll';

// Every English key must have an Amharic text: `satisfies Messages` fails the build otherwise
export const am = { ...common, ...shell, ...status, ...validation, ...dashboard, ...production, ...recipes, ...inventory, ...orders, ...quotes, ...purchasing, ...insights, ...admin, ...finance, ...finance2, ...finance3, ...finance4, ...bills, ...finReports, ...settlement, ...payroll } satisfies Messages;
