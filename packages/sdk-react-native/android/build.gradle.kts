buildscript {
  val kotlinVersion = rootProject.ext.get("kotlinVersion") as? String ?: "1.9.24"
  repositories { mavenCentral() }
  dependencies {
    classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:$kotlinVersion")
  }
}

apply(plugin = "com.android.library")
apply(plugin = "kotlin-android")

val expoPlugin = File(project.rootDir, "../node_modules/expo-modules-core/ExpoModulesPlugin.gradle")
if (expoPlugin.exists()) {
  apply(from = expoPlugin)
}

group = "com.galacha.reactnative"
version = "0.1.0"

repositories {
  mavenCentral()
  google()
}

android {
  namespace = "com.galacha.reactnative"
  compileSdk = 34
  defaultConfig { minSdk = 24 }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
  kotlinOptions { jvmTarget = "17" }
}
