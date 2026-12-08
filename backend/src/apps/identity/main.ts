import { startService } from '../../common/bootstrap';
import { IdentityModule } from './identity.module';

void startService('identity', IdentityModule, { crypto: 'vault', serviceIdentity: { callers: ['gateway'] } });
