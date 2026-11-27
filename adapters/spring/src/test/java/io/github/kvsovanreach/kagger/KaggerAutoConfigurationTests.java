package io.github.kvsovanreach.kagger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.web.servlet.MockMvc;

class KaggerAutoConfigurationTests {

  // No component scan: the controller must come from the auto-configuration alone.
  @SpringBootConfiguration
  @EnableAutoConfiguration
  static class TestApp {}

  @Nested
  @SpringBootTest(classes = TestApp.class)
  @AutoConfigureMockMvc
  class Defaults {
    @Autowired MockMvc mvc;

    @Test
    void servesThePageAtDocs() throws Exception {
      mvc.perform(get("/docs"))
          .andExpect(status().isOk())
          .andExpect(content().contentTypeCompatibleWith("text/html"))
          .andExpect(content().string(containsString("Kagger.mount('#kagger', {\"url\":\"/v3/api-docs\"});")))
          .andExpect(content().string(containsString("src=\"/webjars/kagger/kagger.js\"")));
    }

    @Test
    void servesTheBundledAssets() throws Exception {
      mvc.perform(get("/webjars/kagger/kagger.js"))
          .andExpect(status().isOk())
          .andExpect(content().string(containsString("Kagger")));
      mvc.perform(get("/webjars/kagger/kagger.css")).andExpect(status().isOk());
    }
  }

  @Nested
  @SpringBootTest(
      classes = TestApp.class,
      properties = {
        "kagger.path=/reference",
        "kagger.spec-url=/openapi.yaml",
        "kagger.title=Acme </script><b>",
        "kagger.page-title=Acme <API>",
        "kagger.accent-color=#e11d48",
        "kagger.try-it=false",
        "kagger.theme=dark",
        "kagger.logo=/logo.svg",
        "kagger.logo-dark=/logo-white.svg",
        "kagger.accent-color-dark=#ff9aa2",
        "kagger.schemas=false",
        "kagger.persist=false",
        "kagger.oauth-client-id=web </script>",
        "kagger.oauth-scopes=read,write"
      })
  @AutoConfigureMockMvc
  class Customised {
    @Autowired MockMvc mvc;

    @Test
    void appliesProperties() throws Exception {
      mvc.perform(get("/reference"))
          .andExpect(status().isOk())
          .andExpect(content().string(containsString("\"url\":\"/openapi.yaml\"")))
          .andExpect(content().string(containsString("\"accentColor\":{\"light\":\"#e11d48\",\"dark\":\"#ff9aa2\"}")))
          .andExpect(content().string(containsString("\"logo\":{\"light\":\"/logo.svg\",\"dark\":\"/logo-white.svg\"}")))
          .andExpect(content().string(containsString("\"schemas\":false")))
          .andExpect(content().string(containsString("\"persist\":false")))
          .andExpect(content().string(containsString("\"scopes\":[\"read\",\"write\"]")))
          .andExpect(content().string(containsString("\"clientId\":\"web \\u003c/script\\u003e\"")))
          .andExpect(content().string(containsString("\"theme\":\"dark\"")))
          .andExpect(content().string(containsString("\"tryIt\":false")))
          .andExpect(content().string(containsString("<title>Acme &lt;API&gt;</title>")))
          .andExpect(content().string(not(containsString("</script><b>"))));
      mvc.perform(get("/docs")).andExpect(status().isNotFound());
    }

    @Test
    void prefixesTheContextPath() throws Exception {
      mvc.perform(get("/app/reference").contextPath("/app"))
          .andExpect(status().isOk())
          .andExpect(content().string(containsString("\"url\":\"/app/openapi.yaml\"")))
          .andExpect(content().string(containsString("href=\"/app/webjars/kagger/kagger.css\"")));
    }
  }

  @Nested
  @SpringBootTest(classes = TestApp.class, properties = "kagger.enabled=false")
  class Disabled {
    @Autowired ApplicationContext context;

    @Test
    void registersNothing() {
      assertThat(context.getBeansOfType(KaggerController.class)).isEmpty();
    }
  }
}
