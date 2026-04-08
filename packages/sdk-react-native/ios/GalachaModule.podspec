require 'json'
package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'GalachaModule'
  s.version        = package['version']
  s.summary        = 'Galacha session replay SDK for React Native'
  s.description    = 'Native screen capture module for pixel-perfect session replay'
  s.license        = package['license']
  s.author         = 'Galacha'
  s.homepage       = 'https://galacha.me'
  s.platforms      = { :ios => '13.4' }
  s.swift_version  = '5.4'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
