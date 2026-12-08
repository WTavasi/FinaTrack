import { startService } from '../../common/bootstrap';
import { AuditSinkModule } from './audit-sink.module';

void startService('audit-sink', AuditSinkModule, { crypto: true });
