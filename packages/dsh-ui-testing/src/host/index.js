import { mountUiTestingService } from './service.js';

export default {
  inject: ['profileContext','connection'],
  apply(ctx,config) { mountUiTestingService(ctx,config); },
};
