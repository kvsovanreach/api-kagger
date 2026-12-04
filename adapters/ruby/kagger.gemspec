# frozen_string_literal: true

require_relative "lib/kagger"

Gem::Specification.new do |spec|
  spec.name = "kagger"
  spec.version = Kagger::VERSION
  spec.summary = "Serve the Kagger API reference (a Swagger UI alternative) from Rails, Sinatra or any Rack app."
  spec.homepage = "https://github.com/kvsovanreach/api-kagger"
  spec.license = "MIT"
  spec.authors = ["Kagger contributors"]
  spec.required_ruby_version = ">= 2.6"
  # lib/kagger/assets holds the bundle, copied there by `npm run build` in the repository root.
  spec.files = Dir["lib/**/*", "README.md"]
  spec.metadata = { "source_code_uri" => "https://github.com/kvsovanreach/api-kagger/tree/main/adapters/ruby" }
end
