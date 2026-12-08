import { ConfigError, loadConfig } from '../../src/common/config/env';

const base = {
  NODE_ENV: 'test',
  SERVICE_NAME: 'identity',
  HOST: '172.31.2.10',
  PORT: '3000',
  DATA_REGION: 'local',
  DATA_STORE_REGIONS: 'postgres=local,redis=local,vault=local',
};

describe('loadConfig', () => {
  it('accepts a valid environment', () => {
    const config = loadConfig(base, 'identity');
    expect(config.port).toBe(3000);
    expect(config.dataStoreRegions.get('postgres')).toBe('local');
  });

  it('refuses a data store outside DATA_REGION (ADR-0013)', () => {
    expect(() => loadConfig({ ...base, DATA_STORE_REGIONS: 'postgres=local,vault=us-east' }, 'identity')).toThrow(
      ConfigError,
    );
  });

  it('refuses to bind to every interface (ADR-0008)', () => {
    expect(() => loadConfig({ ...base, HOST: '0.0.0.0' }, 'identity')).toThrow(ConfigError);
  });

  it('refuses a mismatched service name', () => {
    expect(() => loadConfig(base, 'gateway')).toThrow(ConfigError);
  });

  it.each(['NODE_ENV', 'HOST', 'PORT', 'DATA_REGION'])('refuses a missing %s', (name) => {
    const env = Object.fromEntries(Object.entries(base).filter(([key]) => key !== name));
    expect(() => loadConfig(env, 'identity')).toThrow(ConfigError);
  });

  it.each(['postgres', 'postgres=', '=local', 'postgres=local=x', 'postgres=local,postgres=local', 'Pg=local'])(
    'refuses malformed DATA_STORE_REGIONS %p',
    (value) => {
      expect(() => loadConfig({ ...base, DATA_STORE_REGIONS: value }, 'identity')).toThrow(ConfigError);
    },
  );

  it('names variables, never values, in the error', () => {
    try {
      loadConfig({ ...base, PORT: 'secret-looking-value' }, 'identity');
      fail('expected ConfigError');
    } catch (error) {
      expect(String(error)).toContain('PORT');
      expect(String(error)).not.toContain('secret-looking-value');
    }
  });
});
