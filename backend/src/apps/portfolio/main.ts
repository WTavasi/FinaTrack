import { startService } from '../../common/bootstrap';
import { PortfolioModule } from './portfolio.module';

void startService('portfolio', PortfolioModule);
