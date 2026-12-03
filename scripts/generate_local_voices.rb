#!/usr/bin/env ruby
# Generates fast, lightweight local AAC (.m4a) rally co-driver voice clips using macOS say + afconvert.
require 'json'
require 'fileutils'

ROOT = File.expand_path('..', __dir__)
VOCAB = JSON.parse(File.read(File.join(ROOT, 'assets/voice/vocab.json')))

VOICES = {
  'en' => { voice: 'Daniel', rate: 195 },
  'es' => { voice: 'Paulina', rate: 195 },
}

VOICES.each do |lang, cfg|
  out_dir = File.join(ROOT, 'assets/voice', lang)
  FileUtils.mkdir_p(out_dir)
  VOCAB[lang].each do |key, text|
    tmp_aiff = "/tmp/rally_#{lang}_#{key}.aiff"
    out_m4a = File.join(out_dir, "#{key}.m4a")
    system('/usr/bin/say', '-v', cfg[:voice], '-r', cfg[:rate].to_s, '-o', tmp_aiff, text) || raise("say failed for #{key}")
    system('/usr/bin/afconvert', '-f', 'm4af', '-d', 'aac', '-b', '48000', tmp_aiff, out_m4a) || raise("afconvert failed for #{key}")
    File.delete(tmp_aiff) if File.exist?(tmp_aiff)
  end
  puts "Generated #{VOCAB[lang].size} local #{lang.upcase} clips (#{cfg[:voice]}) -> assets/voice/#{lang}/"
end
