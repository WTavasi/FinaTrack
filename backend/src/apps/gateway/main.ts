import { startService } from '../../common/bootstrap';
import { GatewayModule } from './gateway.module';

void startService('gateway', GatewayModule, { crypto: 'gateway-local', serviceIdentity: { callers: [] } });
