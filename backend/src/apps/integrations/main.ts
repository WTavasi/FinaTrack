import { startService } from '../../common/bootstrap';
import { IntegrationsModule } from './integrations.module';

void startService('integrations', IntegrationsModule, { crypto: 'vault' });
