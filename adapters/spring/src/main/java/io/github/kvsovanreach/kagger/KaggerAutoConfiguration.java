package io.github.kvsovanreach.kagger;

import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;

/** Registers the Kagger page in servlet (Spring MVC) applications unless {@code kagger.enabled=false}. */
@AutoConfiguration
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@ConditionalOnProperty(prefix = "kagger", name = "enabled", havingValue = "true", matchIfMissing = true)
@EnableConfigurationProperties(KaggerProperties.class)
public class KaggerAutoConfiguration {

  @Bean
  @ConditionalOnMissingBean
  public KaggerController kaggerController(KaggerProperties properties) {
    return new KaggerController(properties);
  }
}
